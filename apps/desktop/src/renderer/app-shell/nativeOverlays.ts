/**
 * Native host-owned overlay composition (ADR-0149 / ADR-0151): mounts every
 * first-party modal, picker, lightbox, confirmation, and toast controller
 * directly over the vanilla primitives and `OverlayHost` stack. No React.
 */
import { mountConfirmDialog, type ConfirmDialogHandle } from "@workspace/ui/components/confirm-dialog";
import { mountImageLightbox, type ImageLightboxHandle } from "@workspace/ui/components/lightbox";
import type { KeybindingService } from "@workspace/keybindings/pure";
import type { OverlayKeyHandlers } from "./overlayKeymapScopes";
import { DisposableStore } from "@workspace/utils/pure";
import type { EditorViewServices } from "../features/editor/types";
import {
  dismissComposerStepFromRuntime,
  dismissPasteAsPickerFromRuntime,
  getComposerStepFromRuntime,
  getPendingPasteAsFromRuntime,
  handleComposerStepKeyFromRuntime,
  subscribeComposerStepFromRuntime,
  subscribePasteAsPickerFromRuntime,
  visiblePasteWarningsFromRuntime,
} from "../features/editor/runtime";
import type {
  PreviewDeps,
  SearchAppLike,
  SearchEventsLike,
  QuickSwitcherOpenOptions,
} from "../features/search";
import type { App } from "../shared/app";
import type { HostPresentation } from "../shared/app/hostPresentation";
import type { ClipboardService } from "../shared/services/clipboardService";
import { getActiveNote } from "../shared/hooks/useActiveNote";
import {
  confirmDeleteEntries,
  createNoteFromQuery,
  openNote,
} from "../shared/actions/workspaceActions";
import { openInSystem } from "../shared/actions/openEntry";
import type { OverlayHost, OverlayKind } from "./overlayHost";
import { createOrphanAttachmentsSection } from "./deleteConfirmOrphans";

export interface NativeOverlaysOptions {
  readonly app: App;
  readonly services: EditorViewServices;
  readonly overlayHost: OverlayHost;
  readonly previewDeps?: PreviewDeps;
  readonly getPreviewDeps?: () => Promise<PreviewDeps>;
  readonly keymap: KeybindingService;
  readonly clipboard?: ClipboardService;
  readonly vaultPath?: string | null;
  readonly hostPresentation: HostPresentation;
}

function sameKeyHandlers(
  a: OverlayKeyHandlers | undefined,
  b: OverlayKeyHandlers | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((key) => a[key] === b[key]);
}

export function mountNativeOverlays(
  options: NativeOverlaysOptions,
): () => void {
  const {
    app,
    services,
    overlayHost,
    previewDeps,
    getPreviewDeps,
    keymap,
    clipboard,
    vaultPath,
  } = options;
  const resolvePreviewDeps = async (): Promise<PreviewDeps> => {
    if (previewDeps) return previewDeps;
    if (getPreviewDeps) return getPreviewDeps();
    throw new Error("Preview dependencies are not configured.");
  };
  const host = options.hostPresentation;
  const presentation = app.presentation;
  const store = new DisposableStore();
  let disposed = false;
  store.add(() => { disposed = true; });
  const createLazy = <T extends { destroy(): void }>(label: string, load: () => Promise<T>) => {
    let instance: T | null = null;
    let loading = false;
    store.add(() => instance?.destroy());
    return {
      get: () => instance,
      ensure: (): void => {
        if (instance || loading || disposed) return;
        loading = true;
        void load().then((created) => {
          if (disposed) created.destroy();
          else instance = created;
        }).catch((err) => {
          loading = false;
          console.error(`[overlays] failed to load ${label}:`, err);
        });
      },
    };
  };

  const overlayHandles = new Map<OverlayKind, { open: boolean; onEscape?: () => void; keys?: OverlayKeyHandlers }>();
  const syncOverlay = (kind: OverlayKind, open: boolean, onEscape?: () => void, keys?: OverlayKeyHandlers): void => {
    const previous = overlayHandles.get(kind);
    if (previous?.open === open) {
      if (!open) return;
      if (onEscape) previous.onEscape = onEscape;
      if (!sameKeyHandlers(previous.keys, keys)) {
        previous.keys = keys;
        overlayHost.openOverlay({ id: kind, kind, onEscape: onEscape ?? previous.onEscape, ...(keys ? { keys } : {}) });
      }
      return;
    }
    overlayHandles.set(kind, { open, onEscape, keys });
    if (open) overlayHost.openOverlay({ id: kind, kind, onEscape, ...(keys ? { keys } : {}) });
    else overlayHost.closeOverlay(kind);
  };
  const watchOverlay = (
    kind: OverlayKind,
    read: () => boolean,
    onEscape?: () => void,
  ): void => {
    syncOverlay(kind, read(), onEscape);
  };
  store.add(() => {
    for (const [kind, entry] of overlayHandles) {
      if (entry.open) overlayHost.closeOverlay(kind);
    }
    overlayHandles.clear();
    const palette = host.commandPalette.getState();
    if (palette.open) palette.closePalette();
    const preview = host.themePreview.getState();
    if (preview.isOpen) {
      if (preview.initialThemeId) preview.revert();
      else preview.close();
    } else {
      preview.close();
    }
  });

  // Command palette: overlay scope stays synchronous; UI bundle loads lazily on first open.
  const commandPaletteStore = host.commandPalette;
  let commandPaletteOpen = commandPaletteStore.getState().open;
  const commandPalette = createLazy("command palette", async () =>
    (await import("../features/editor")).mountCommandPalette({ keybindingService: keymap, store: commandPaletteStore }),
  );
  const closeCommandPalette = (): void => commandPaletteStore.getState().closePalette();
  const syncCommandPaletteOverlay = (): void => {
    commandPaletteOpen = commandPaletteStore.getState().open;
    if (commandPaletteOpen) commandPalette.ensure();
    watchOverlay("command-palette", () => commandPaletteOpen, closeCommandPalette);
  };
  const unsubCommandPalette = commandPaletteStore.subscribe((next) => {
    if (next.open !== commandPaletteOpen) syncCommandPaletteOverlay();
  });
  syncCommandPaletteOverlay();
  store.add(() => { unsubCommandPalette(); syncOverlay("command-palette", false); });

  // Search modal & quick switcher: overlay scopes stay synchronous; UI loads on first open.
  const searchModal = createLazy("search modal", async () => {
    const [mod, deps] = await Promise.all([
      import("../features/search"),
      resolvePreviewDeps(),
    ]);
    return mod.mountSearchModal({
      onOpen: (path, target) => void openNote(path, { ...(target?.line !== undefined ? { line: target.line } : {}), ...(target?.mode !== undefined ? { mode: target.mode } : {}) }),
      previewDeps: deps,
      app: { events: app.events as unknown as SearchEventsLike, search: app.search } satisfies SearchAppLike,
      services,
    });
  });
  const quickSwitcher = createLazy("quick switcher", async () => {
    const mod = await import("../features/search");
    return mod.mountQuickSwitcher({
      search: app.search,
      onOpen: (path, openOptions) => void openNote(path, { mode: openOptions?.mode ?? "current" }),
      onCreate: async (name: string, openOptions?: QuickSwitcherOpenOptions) => createNoteFromQuery(name, { mode: openOptions?.mode }),
      getRecentPaths: () => [...app.recents.paths],
      views: app.views as unknown as Parameters<typeof mod.mountQuickSwitcher>[0]["views"],
    });
  });
  const escapeSearch = (): void => {
    const modal = searchModal.get();
    if (modal) modal.handleEscape();
    else app.search.getState().closeSearch();
  };
  const syncSearchOverlays = (): void => {
    const state = app.search.getState();
    if (state.isSearchOpen) searchModal.ensure();
    if (state.isSwitcherOpen) quickSwitcher.ensure();
    syncOverlay("search", state.isSearchOpen, escapeSearch);
    syncOverlay("quick-switcher", state.isSwitcherOpen, () => app.search.getState().closeSwitcher());
  };
  store.add(app.search.subscribe(syncSearchOverlays));
  syncSearchOverlays();

  // Export dialog, template picker, and task modal (lazy on first open)
  const exportStore = presentation.exportStore;
  const exportDialog = createLazy("export dialog", async () => {
    const [mod, deps] = await Promise.all([
      import("../features/export"),
      resolvePreviewDeps(),
    ]);
    return mod.mountExportDialog({ previewDeps: deps, store: exportStore });
  });
  store.add(exportStore.subscribe((state, prev) => {
    if (state.isOpen === prev.isOpen) return;
    if (state.isOpen) exportDialog.ensure();
    syncOverlay("export", state.isOpen, () => exportStore.getState().close());
  }));
  if (exportStore.getState().isOpen) exportDialog.ensure();
  syncOverlay("export", exportStore.getState().isOpen, () => exportStore.getState().close());

  const templateStore = presentation.templates.picker;
  const templatePicker = createLazy("template picker", async () =>
    (await import("../features/templates")).mountTemplatePicker({ presentation: presentation.templates }),
  );
  store.add(templateStore.subscribe((state, prev) => {
    if (state.isOpen === prev.isOpen) return;
    if (state.isOpen) templatePicker.ensure();
    syncOverlay("template-picker", state.isOpen, () => templateStore.getState().close());
  }));
  if (templateStore.getState().isOpen) templatePicker.ensure();
  syncOverlay("template-picker", templateStore.getState().isOpen, () => templateStore.getState().close());

  const taskModalStore = presentation.taskModal;
  const taskModal = createLazy("task modal", async () => {
    const mod = await import("../features/tasks");
    return mod.mountCreateTaskModal({ getActivePath: () => getActiveNote()?.path ?? null, getTaskLine: mod.getTaskLine, store: taskModalStore });
  });
  store.add(taskModalStore.subscribe((state, prev) => {
    if (state.isOpen === prev.isOpen) return;
    if (state.isOpen) taskModal.ensure();
    syncOverlay("create-task", state.isOpen, () => taskModalStore.getState().close());
  }));
  if (taskModalStore.getState().isOpen) taskModal.ensure();
  syncOverlay("create-task", taskModalStore.getState().isOpen, () => taskModalStore.getState().close());

  // Paste-as chooser and warnings (lazy on first active paste request/warning)
  const pastePicker = createLazy("paste picker", async () =>
    (await import("../features/editor")).mountPasteAsPicker({ showProvenance: Boolean(host.settingsData.get("pasteShowProvenance")) }),
  );
  const syncPastePicker = () => {
    const active = Boolean(getPendingPasteAsFromRuntime()) || visiblePasteWarningsFromRuntime().length > 0;
    if (active) pastePicker.ensure();
    syncOverlay("paste-as", active, () => dismissPasteAsPickerFromRuntime());
  };
  store.add(subscribePasteAsPickerFromRuntime(syncPastePicker));
  syncPastePicker();
  store.add(host.settingsData.subscribe((values, prev) => {
    if (values.pasteShowProvenance !== prev.pasteShowProvenance) {
      pastePicker.get()?.update({ showProvenance: Boolean(values.pasteShowProvenance) });
    }
  }));

  // Composer overlay (lazy on first active composer step)
  const composerOverlay = createLazy("composer overlay", async () =>
    (await import("../features/editor")).mountComposerOverlay(),
  );
  const composerKeys = {
    ArrowLeft: handleComposerStepKeyFromRuntime, ArrowRight: handleComposerStepKeyFromRuntime,
    ArrowUp: handleComposerStepKeyFromRuntime, ArrowDown: handleComposerStepKeyFromRuntime,
    Enter: handleComposerStepKeyFromRuntime, Tab: handleComposerStepKeyFromRuntime,
  };
  const syncComposer = () => {
    const active = Boolean(getComposerStepFromRuntime()?.rect);
    if (active) composerOverlay.ensure();
    syncOverlay("composer", active, dismissComposerStepFromRuntime, composerKeys);
  };
  store.add(subscribeComposerStepFromRuntime(syncComposer));
  syncComposer();

  // Theme picker modal (lazy on first open)
  const themePreview = host.themePreview;
  const themePicker = createLazy("theme picker", async () => {
    const mod = await import("../features/settings");
    const state = themePreview.getState();
    return mod.mountThemePickerModal({
      isOpen: state.isOpen,
      initialThemeId: state.initialThemeId,
      onSelectTheme: (id) => themePreview.getState().setCandidate(id as never),
      onCommit: (origin) => themePreview.getState().commit(origin),
      onRevert: () => themePreview.getState().revert(),
    });
  });
  const syncThemePicker = () => {
    const state = themePreview.getState();
    if (state.isOpen) themePicker.ensure();
    themePicker.get()?.update({ isOpen: state.isOpen, initialThemeId: state.initialThemeId });
    syncOverlay("theme-picker", state.isOpen, () => themePreview.getState().revert());
  };
  store.add(themePreview.subscribe(syncThemePicker));
  syncThemePicker();

  // File recovery modal (lazy on first open)
  const vaultModalStore = presentation.vaultModal;
  const recoveryModal = createLazy("recovery modal", async () => {
    const mod = await import("../features/vault");
    const state = vaultModalStore.getState();
    return mod.mountFileRecoveryModal({
      open: state.isRecoveryOpen,
      onOpenChange: (open) => { if (!open) vaultModalStore.getState().closeRecovery(); },
      initialPath: state.recoveryPath,
      onRestored: (path) => {
        app.editorControllers?.reloadPath?.(path);
        void presentation.vaultTree.refresh.refresh();
        overlayHost.notices.showRecoveryRestored(path);
      },
      getEndpoints: () => app.endpoints,
    });
  });
  const syncRecovery = () => {
    const state = vaultModalStore.getState();
    if (state.isRecoveryOpen) recoveryModal.ensure();
    recoveryModal.get()?.update({ open: state.isRecoveryOpen, initialPath: state.recoveryPath });
    syncOverlay("file-recovery", state.isRecoveryOpen, () => vaultModalStore.getState().closeRecovery());
  };
  store.add(vaultModalStore.subscribe(syncRecovery));
  syncRecovery();

  // Delete confirmation (explorer store)
  const explorerStore = presentation.vaultExplorer;
  const orphanSection = createOrphanAttachmentsSection((checked) => {
    explorerStore.getState().setDeleteOrphanAssets(checked);
  });
  store.add(() => orphanSection.destroy());
  let lastOrphanQueryKey = "";
  const deleteDialog: ConfirmDialogHandle = mountConfirmDialog({
    open: false,
    onOpenChange: (open) => {
      if (!open) explorerStore.getState().setDeleteConfirmOpen(false);
    },
    title: "Delete note",
    description: "",
    confirmLabel: "Delete",
    variant: "destructive",
    onConfirm: async () => {
      await confirmDeleteEntries();
    },
  });
  store.add(() => deleteDialog.destroy());
  const syncDelete = () => {
    const state = explorerStore.getState();
    const count = state.pendingDeletePaths.length;
    const queryKey = state.isDeleteConfirmOpen
      ? state.pendingDeletePaths.join("\0")
      : "";
    if (queryKey !== lastOrphanQueryKey) {
      lastOrphanQueryKey = queryKey;
      if (state.isDeleteConfirmOpen && count > 0) {
        const snapshotPaths = [...state.pendingDeletePaths];
        void app.endpoints.queries
          .get_orphaned_attachments({ paths: snapshotPaths })
          .then((res) => {
            if (res.ok) {
              explorerStore
                .getState()
                .setPendingOrphanAssets(snapshotPaths, res.value);
            }
          })
          .catch(() => {
            // Fail closed: keep orphan list empty if query fails.
          });
      }
    }
    const hasOrphans = state.pendingOrphanAssets.length > 0;
    if (hasOrphans) {
      orphanSection.update(state.pendingOrphanAssets, state.deleteOrphanAssets);
    }
    deleteDialog.update({
      open: state.isDeleteConfirmOpen,
      title: count > 1 ? "Delete selected items" : "Delete note",
      description:
        count > 1
          ? `Move ${count} selected items to the system trash?`
          : `Move "${state.pendingDeleteName}" to the system trash?`,
      extraContent: hasOrphans ? orphanSection.element : null,
      confirmLabel: "Delete",
      variant: "destructive",
      onOpenChange: (open) => {
        if (!open) explorerStore.getState().setDeleteConfirmOpen(false);
      },
      onConfirm: async () => {
        await confirmDeleteEntries();
      },
    });
    syncOverlay("delete-confirm", state.isDeleteConfirmOpen, () =>
      explorerStore.getState().setDeleteConfirmOpen(false),
    );
  };
  store.add(explorerStore.subscribe(syncDelete));
  syncDelete();

  // Image lightbox
  const lightboxStore = presentation.lightbox;
  const lightbox: ImageLightboxHandle = mountImageLightbox({
    open: false,
    items: [],
    activeIndex: 0,
    onIndexChange: (index) =>
      lightboxStore.getState().setActiveIndex(index),
    onClose: () => lightboxStore.getState().closeLightbox(),
    onOpenSystem: (target) => {
      void openInSystem(target);
    },
    onCopyImage: (item) => {
      void clipboard?.copyImageFromUrl(item.url);
    },
  });
  store.add(() => lightbox.destroy());
  const syncLightbox = () => {
    const state = lightboxStore.getState();
    lightbox.update({
      open: state.isOpen,
      items: state.items,
      activeIndex: state.activeIndex,
      sourceRect: state.sourceRect,
    });
    syncOverlay("lightbox", state.isOpen, () =>
      lightboxStore.getState().closeLightbox(),
    );
  };
  store.add(lightboxStore.subscribe(syncLightbox));
  syncLightbox();

  // Tag color stylesheet + appearance effects (deferred off critical boot path)
  let tagStyles: { destroy(): void } | null = null;
  void import("../features/tags").then((mod) => {
    if (disposed) return;
    tagStyles = mod.mountTagColorStyles(
      document.head ?? document.body,
      app as unknown as Parameters<typeof mod.mountTagColorStyles>[1],
    );
  }).catch((err) => {
    console.error("[overlays] failed to load tag color styles:", err);
  });
  store.add(() => tagStyles?.destroy());

  // Obsidian import prompt (deferred off critical boot path)
  let onboardingPrompt: {
    update(opts: { vaultPath?: string; ready: boolean; indexingSettled: boolean }): void;
    destroy(): void;
  } | null = null;
  let onboardingLoading = false;
  const syncOnboarding = (): void => {
    if (!vaultPath) return;
    if (!onboardingPrompt && !onboardingLoading && !disposed) {
      onboardingLoading = true;
      void import("../features/onboarding").then((mod) => {
        if (disposed) return;
        onboardingPrompt = mod.mountObsidianImportPrompt({
          vaultPath: vaultPath ?? undefined,
          ready: Boolean(vaultPath),
          indexingSettled: !app.vault.indexingSnapshot.isIndexing,
          onApplied: (report) => {
            host.settingsData.merge(report.applied);
          },
          onboarding: presentation.onboarding,
        });
      }).catch((err) => {
        onboardingLoading = false;
        console.error("[overlays] failed to load onboarding prompt:", err);
      });
      return;
    }
    onboardingPrompt?.update({
      vaultPath: vaultPath ?? undefined,
      ready: Boolean(vaultPath),
      indexingSettled: !app.vault.indexingSnapshot.isIndexing,
    });
  };
  if (vaultPath) syncOnboarding();
  store.add(() => onboardingPrompt?.destroy());
  store.add(app.vault.subscribeIndexing(syncOnboarding));

  return () => {
    store.dispose();
  };
}
