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
  dismissComposerStep,
  getComposerStep,
  handleComposerStepKey,
  mountCommandPalette,
  mountComposerOverlay,
  mountPasteAsPicker,
  subscribeComposerStep,
  subscribePasteAsPicker,
  getPendingPasteAs,
  dismissPasteAsPicker,
  visiblePasteWarnings,
} from "../features/editor";
import { mountExportDialog } from "../features/export";
import { mountThemePickerModal } from "../features/settings";
import {
  mountQuickSwitcher,
  mountSearchModal,
  type PreviewDeps,
  type SearchAppLike,
  type SearchEventsLike,
  type QuickSwitcherOpenOptions,
} from "../features/search";
import { mountTagColorStyles } from "../features/tags";
import { mountCreateTaskModal, getTaskLine } from "../features/tasks";
import { mountTemplatePicker } from "../features/templates";
import { mountObsidianImportPrompt } from "../features/onboarding";
import { mountFileRecoveryModal } from "../features/vault";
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
  readonly previewDeps: PreviewDeps;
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
    keymap,
    clipboard,
    vaultPath,
  } = options;
  const host = options.hostPresentation;
  const presentation = app.presentation;
  const store = new DisposableStore();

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

  // Command palette: register the overlay scope before the controller pushes
  // its modal-local Escape binding so LIFO Escape reaches the palette first.
  const commandPaletteStore = host.commandPalette;
  let commandPaletteOpen = commandPaletteStore.getState().open;
  const closeCommandPalette = (): void =>
    commandPaletteStore.getState().closePalette();
  const syncCommandPaletteOverlay = (): void => {
    commandPaletteOpen = commandPaletteStore.getState().open;
    watchOverlay(
      "command-palette",
      () => commandPaletteOpen,
      closeCommandPalette,
    );
  };
  const unsubCommandPalette = commandPaletteStore.subscribe((next) => {
    if (next.open === commandPaletteOpen) return;
    syncCommandPaletteOverlay();
  });
  syncCommandPaletteOverlay();
  const commandPalette = mountCommandPalette({
    keybindingService: keymap,
    store: commandPaletteStore,
  });
  store.add(() => commandPalette.destroy());
  store.add(() => {
    unsubCommandPalette();
    syncOverlay("command-palette", false);
  });

  // Search modal
  const searchModal = mountSearchModal({
    onOpen: (path, target) => {
      void openNote(path, {
        ...(target?.line !== undefined ? { line: target.line } : {}),
        ...(target?.mode !== undefined ? { mode: target.mode } : {}),
      });
    },
    previewDeps,
    app: {
      events: app.events as unknown as SearchEventsLike,
      search: app.search,
    } satisfies SearchAppLike,
    services,
  });
  store.add(() => searchModal.destroy());
  store.add(
    app.search.subscribe(() => {
      const state = app.search.getState();
      syncOverlay("search", state.isSearchOpen, () =>
        searchModal.handleEscape(),
      );
      syncOverlay("quick-switcher", state.isSwitcherOpen, () =>
        app.search.getState().closeSwitcher(),
      );
    }),
  );
  syncOverlay("search", app.search.getState().isSearchOpen, () =>
    searchModal.handleEscape(),
  );
  syncOverlay("quick-switcher", app.search.getState().isSwitcherOpen, () =>
    app.search.getState().closeSwitcher(),
  );

  // Quick switcher
  const quickSwitcher = mountQuickSwitcher({
    search: app.search,
    onOpen: (path, openOptions) => {
      void openNote(path, { mode: openOptions?.mode ?? "current" });
    },
    onCreate: async (
      name: string,
      openOptions?: QuickSwitcherOpenOptions,
    ) => {
      return createNoteFromQuery(name, { mode: openOptions?.mode });
    },
    getRecentPaths: () => [...app.recents.paths],
    views: app.views as unknown as Parameters<typeof mountQuickSwitcher>[0]["views"],
  });
  store.add(() => quickSwitcher.destroy());

  // Export dialog
  const exportStore = presentation.exportStore;
  const exportDialog = mountExportDialog({
    previewDeps,
    store: exportStore,
  });
  store.add(() => exportDialog.destroy());
  store.add(
    exportStore.subscribe((state, prev) => {
      if (state.isOpen === prev.isOpen) return;
      syncOverlay("export", state.isOpen, () =>
        exportStore.getState().close(),
      );
    }),
  );
  syncOverlay("export", exportStore.getState().isOpen, () =>
    exportStore.getState().close(),
  );

  // Template picker
  const templateStore = presentation.templates.picker;
  const templatePicker = mountTemplatePicker({
    presentation: presentation.templates,
  });
  store.add(() => templatePicker.destroy());
  store.add(
    templateStore.subscribe((state, prev) => {
      if (state.isOpen === prev.isOpen) return;
      syncOverlay("template-picker", state.isOpen, () =>
        templateStore.getState().close(),
      );
    }),
  );
  syncOverlay("template-picker", templateStore.getState().isOpen, () =>
    templateStore.getState().close(),
  );

  // Create/edit task modal
  const taskModalStore = presentation.taskModal;
  const taskModal = mountCreateTaskModal({
    getActivePath: () => getActiveNote()?.path ?? null,
    getTaskLine,
    store: taskModalStore,
  });
  store.add(() => taskModal.destroy());
  store.add(
    taskModalStore.subscribe((state, prev) => {
      if (state.isOpen === prev.isOpen) return;
      syncOverlay("create-task", state.isOpen, () =>
        taskModalStore.getState().close(),
      );
    }),
  );
  syncOverlay("create-task", taskModalStore.getState().isOpen, () =>
    taskModalStore.getState().close(),
  );

  // Paste-as chooser and warnings
  const pastePicker = mountPasteAsPicker({
    showProvenance: Boolean(host.settingsData.get("pasteShowProvenance")),
  });
  store.add(() => pastePicker.destroy());
  const syncPastePicker = () => {
    const active =
      Boolean(getPendingPasteAs()) || visiblePasteWarnings().length > 0;
    syncOverlay("paste-as", active, () => dismissPasteAsPicker());
  };
  store.add(subscribePasteAsPicker(syncPastePicker));
  syncPastePicker();
  store.add(
    host.settingsData.subscribe((values, prev) => {
      if (values.pasteShowProvenance !== prev.pasteShowProvenance) {
        pastePicker.update({
          showProvenance: Boolean(values.pasteShowProvenance),
        });
      }
    }),
  );

  // Composer overlay
  const composerOverlay = mountComposerOverlay();
  store.add(() => composerOverlay.destroy());
  const composerKeys = {
    ArrowLeft: handleComposerStepKey, ArrowRight: handleComposerStepKey, ArrowUp: handleComposerStepKey,
    ArrowDown: handleComposerStepKey, Enter: handleComposerStepKey, Tab: handleComposerStepKey,
  };
  const syncComposer = () => syncOverlay("composer", Boolean(getComposerStep()?.rect), dismissComposerStep, composerKeys);
  store.add(subscribeComposerStep(syncComposer));
  syncComposer();

  // Theme picker modal (live preview store)
  const themePreview = host.themePreview;
  const themePicker = mountThemePickerModal({
    isOpen: false,
    initialThemeId: null,
    onSelectTheme: (id) => {
      themePreview.getState().setCandidate(id as never);
    },
    onCommit: (origin) => {
      themePreview.getState().commit(origin);
    },
    onRevert: () => {
      themePreview.getState().revert();
    },
  });
  store.add(() => themePicker.destroy());
  const syncThemePicker = () => {
    const state = themePreview.getState();
    themePicker.update({
      isOpen: state.isOpen,
      initialThemeId: state.initialThemeId,
    });
    syncOverlay("theme-picker", state.isOpen, () =>
      themePreview.getState().revert(),
    );
  };
  store.add(themePreview.subscribe(syncThemePicker));
  syncThemePicker();

  // File recovery modal
  const vaultModalStore = presentation.vaultModal;
  const recoveryModal = mountFileRecoveryModal({
    open: false,
    onOpenChange: (open) => {
      if (!open) vaultModalStore.getState().closeRecovery();
    },
    initialPath: null,
    onRestored: (path) => {
      app.editorControllers?.reloadPath?.(path);
      void presentation.vaultTree.refresh.refresh();
      overlayHost.notices.showRecoveryRestored(path);
    },
    getEndpoints: () => app.endpoints,
  });
  store.add(() => recoveryModal.destroy());
  const syncRecovery = () => {
    const state = vaultModalStore.getState();
    recoveryModal.update({
      open: state.isRecoveryOpen,
      initialPath: state.recoveryPath,
    });
    syncOverlay("file-recovery", state.isRecoveryOpen, () =>
      vaultModalStore.getState().closeRecovery(),
    );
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

  // Tag color stylesheet + appearance effects
  const tagStyles = mountTagColorStyles(
    document.head ?? document.body,
    app as unknown as Parameters<typeof mountTagColorStyles>[1],
  );
  store.add(() => tagStyles.destroy());

  // Obsidian import prompt
  const syncOnboarding = (
    prompt: ReturnType<typeof mountObsidianImportPrompt>,
  ) => {
    prompt.update({
      vaultPath: vaultPath ?? undefined,
      ready: Boolean(vaultPath),
      indexingSettled: !app.vault.indexingSnapshot.isIndexing,
    });
  };
  const onboardingPrompt = mountObsidianImportPrompt({
    vaultPath: vaultPath ?? undefined,
    ready: Boolean(vaultPath),
    indexingSettled: !app.vault.indexingSnapshot.isIndexing,
    onApplied: (report) => {
      host.settingsData.merge(report.applied);
    },
    onboarding: presentation.onboarding,
  });
  store.add(() => onboardingPrompt.destroy());
  store.add(
    app.vault.subscribeIndexing(() => {
      syncOnboarding(onboardingPrompt);
    }),
  );

  return () => {
    store.dispose();
  };
}
