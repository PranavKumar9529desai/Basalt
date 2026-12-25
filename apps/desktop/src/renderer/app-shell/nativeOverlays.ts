/**
 * Native host-owned overlay composition (ADR-0149 / ADR-0151): mounts every
 * first-party modal, picker, lightbox, confirmation, and toast controller
 * directly over the vanilla primitives and `OverlayHost` stack. No React.
 */
import { mountConfirmDialog, type ConfirmDialogHandle } from "@workspace/ui/components/confirm-dialog";
import { mountImageLightbox, type ImageLightboxHandle } from "@workspace/ui/components/lightbox";
import type { KeybindingService } from "@workspace/keybindings/pure";
import { DisposableStore } from "@workspace/utils/pure";
import type { EditorViewServices } from "../features/editor/types";
import {
  dismissComposerStep,
  getComposerStep,
  mountCommandPalette,
  mountComposerOverlay,
  mountPasteAsPicker,
  subscribeComposerStep,
  subscribePasteAsPicker,
  useCommandPaletteStore,
  useLightboxStore,
  getPendingPasteAs,
  dismissPasteAsPicker,
  visiblePasteWarnings,
} from "../features/editor";
import { mountExportDialog, useExportStore } from "../features/export";
import {
  getSetting,
  mergeSettings,
  mountSettingsModal,
  mountThemePickerModal,
  useLiveThemePreviewStore,
  useSettingsModalStore,
  useSettingsStore,
} from "../features/settings";
import {
  mountQuickSwitcher,
  mountSearchModal,
  type PreviewDeps,
  type SearchAppLike,
  type SearchEventsLike,
  type QuickSwitcherOpenOptions,
} from "../features/search";
import { mountTagColorStyles } from "../features/tags";
import { mountCreateTaskModal, getTaskLine, useTaskModalStore } from "../features/tasks";
import { mountTemplatePicker, useTemplatePickerStore } from "../features/templates";
import { mountObsidianImportPrompt } from "../features/onboarding";
import {
  mountFileRecoveryModal,
  useVaultExplorerStore,
  useVaultModalStore,
} from "../features/vault";
import type { App } from "../shared/app";
import type { ClipboardService } from "../shared/services/clipboardService";
import { getActiveNote } from "../shared/hooks/useActiveNote";
import {
  confirmDeleteEntries,
  createNoteFromQuery,
  openNote,
  refreshTree,
} from "../shared/actions/workspaceActions";
import { openInSystem } from "../shared/actions/openEntry";
import type { OverlayHost, OverlayKind } from "./overlayHost";

export interface NativeOverlaysOptions {
  readonly app: App;
  readonly services: EditorViewServices;
  readonly overlayHost: OverlayHost;
  readonly previewDeps: PreviewDeps;
  readonly keymap: KeybindingService;
  readonly clipboard?: ClipboardService;
  readonly vaultPath?: string | null;
}

export function mountNativeOverlays(
  options: NativeOverlaysOptions,
): () => void {
  const { app, services, overlayHost, previewDeps, keymap, clipboard, vaultPath } = options;
  const store = new DisposableStore();

  const overlayHandles = new Map<OverlayKind, { open: boolean; onEscape?: () => void }>();
  const syncOverlay = (kind: OverlayKind, open: boolean, onEscape?: () => void): void => {
    const previous = overlayHandles.get(kind);
    if (previous?.open === open) {
      if (open && onEscape) previous.onEscape = onEscape;
      return;
    }
    overlayHandles.set(kind, { open, onEscape });
    if (open) {
      overlayHost.openOverlay({ id: kind, kind, onEscape });
    } else {
      overlayHost.closeOverlay(kind);
    }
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
  });

  // Command palette
  const commandPalette = mountCommandPalette({ keybindingService: keymap });
  store.add(() => commandPalette.destroy());
  let commandPaletteOpen = useCommandPaletteStore.getState().open;
  watchOverlay("command-palette", () => commandPaletteOpen);
  const unsubCommandPalette = useCommandPaletteStore.subscribe((next) => {
    if (next.open === commandPaletteOpen) return;
    commandPaletteOpen = next.open;
    watchOverlay("command-palette", () => commandPaletteOpen);
    if (!commandPaletteOpen) useCommandPaletteStore.getState().closePalette();
  });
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
    keymap,
    services,
  });
  store.add(() => searchModal.destroy());
  store.add(
    app.search.subscribe(() => {
      const state = app.search.getState();
      syncOverlay("search", state.isSearchOpen, () =>
        app.search.getState().closeSearch(),
      );
      syncOverlay("quick-switcher", state.isSwitcherOpen, () =>
        app.search.getState().closeSwitcher(),
      );
    }),
  );
  syncOverlay("search", app.search.getState().isSearchOpen, () =>
    app.search.getState().closeSearch(),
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
    keymap,
    views: app.views as unknown as Parameters<typeof mountQuickSwitcher>[0]["views"],
  });
  store.add(() => quickSwitcher.destroy());

  // Settings modal
  const settingsModal = mountSettingsModal({
    keymap,
    getEndpoints: () => app.endpoints,
  });
  store.add(() => settingsModal.destroy());
  store.add(
    useSettingsModalStore.subscribe((state, prev) => {
      if (state.isOpen === prev.isOpen) return;
      syncOverlay("settings", state.isOpen, () =>
        useSettingsModalStore.getState().close(),
      );
    }),
  );
  syncOverlay("settings", useSettingsModalStore.getState().isOpen, () =>
    useSettingsModalStore.getState().close(),
  );

  // Export dialog
  const exportDialog = mountExportDialog({
    previewDeps,
    keymap,
  });
  store.add(() => exportDialog.destroy());
  store.add(
    useExportStore.subscribe((state, prev) => {
      if (state.isOpen === prev.isOpen) return;
      syncOverlay("export", state.isOpen, () =>
        useExportStore.getState().close(),
      );
    }),
  );
  syncOverlay("export", useExportStore.getState().isOpen, () =>
    useExportStore.getState().close(),
  );

  // Template picker
  const templatePicker = mountTemplatePicker({ keymap });
  store.add(() => templatePicker.destroy());
  store.add(
    useTemplatePickerStore.subscribe((state, prev) => {
      if (state.isOpen === prev.isOpen) return;
      syncOverlay("template-picker", state.isOpen, () =>
        useTemplatePickerStore.getState().close(),
      );
    }),
  );
  syncOverlay("template-picker", useTemplatePickerStore.getState().isOpen, () =>
    useTemplatePickerStore.getState().close(),
  );

  // Create/edit task modal
  const taskModal = mountCreateTaskModal({
    getActivePath: () => getActiveNote()?.path ?? null,
    getTaskLine,
  });
  store.add(() => taskModal.destroy());
  store.add(
    useTaskModalStore.subscribe((state, prev) => {
      if (state.isOpen === prev.isOpen) return;
      syncOverlay("create-task", state.isOpen, () =>
        useTaskModalStore.getState().close(),
      );
    }),
  );
  syncOverlay("create-task", useTaskModalStore.getState().isOpen, () =>
    useTaskModalStore.getState().close(),
  );

  // Paste-as chooser and warnings
  const pastePicker = mountPasteAsPicker({
    showProvenance: Boolean(getSetting("pasteShowProvenance")),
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
    useSettingsStore.subscribe((state, prev) => {
      if (
        state.values.pasteShowProvenance !== prev.values.pasteShowProvenance
      ) {
        pastePicker.update({
          showProvenance: Boolean(state.values.pasteShowProvenance),
        });
      }
    }),
  );

  // Composer overlay
  const composerOverlay = mountComposerOverlay();
  store.add(() => composerOverlay.destroy());
  const syncComposer = () => {
    syncOverlay("composer", Boolean(getComposerStep()), () =>
      dismissComposerStep(),
    );
  };
  store.add(subscribeComposerStep(syncComposer));
  syncComposer();

  // Theme picker modal (live preview store)
  const themePicker = mountThemePickerModal({
    isOpen: false,
    initialThemeId: null,
    onSelectTheme: (id) => {
      useLiveThemePreviewStore.getState().setCandidate(id as never);
    },
    onCommit: (origin) => {
      useLiveThemePreviewStore.getState().commit(origin);
    },
    onRevert: () => {
      useLiveThemePreviewStore.getState().revert();
    },
  });
  store.add(() => themePicker.destroy());
  const syncThemePicker = () => {
    const state = useLiveThemePreviewStore.getState();
    themePicker.update({
      isOpen: state.isOpen,
      initialThemeId: state.initialThemeId,
    });
    syncOverlay("theme-picker", state.isOpen, () =>
      useLiveThemePreviewStore.getState().revert(),
    );
  };
  store.add(useLiveThemePreviewStore.subscribe(syncThemePicker));
  syncThemePicker();

  // File recovery modal
  const recoveryModal = mountFileRecoveryModal({
    open: false,
    onOpenChange: (open) => {
      if (!open) useVaultModalStore.getState().closeRecovery();
    },
    initialPath: null,
    onRestored: (path) => {
      app.editorControllers?.reloadPath?.(path);
      void refreshTree();
      overlayHost.notices.showRecoveryRestored(path);
    },
    getEndpoints: () => app.endpoints,
  });
  store.add(() => recoveryModal.destroy());
  const syncRecovery = () => {
    const state = useVaultModalStore.getState();
    recoveryModal.update({
      open: state.isRecoveryOpen,
      initialPath: state.recoveryPath,
    });
    syncOverlay("file-recovery", state.isRecoveryOpen, () =>
      useVaultModalStore.getState().closeRecovery(),
    );
  };
  store.add(useVaultModalStore.subscribe(syncRecovery));
  syncRecovery();

  // Delete confirmation (explorer store)
  const deleteDialog: ConfirmDialogHandle = mountConfirmDialog({
    open: false,
    onOpenChange: (open) => {
      if (!open) useVaultExplorerStore.getState().setDeleteConfirmOpen(false);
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
    const state = useVaultExplorerStore.getState();
    const count = state.pendingDeletePaths.length;
    deleteDialog.update({
      open: state.isDeleteConfirmOpen,
      title: count > 1 ? "Delete selected items" : "Delete note",
      description:
        count > 1
          ? `Permanently delete ${count} selected items? This cannot be undone.`
          : `Permanently delete "${state.pendingDeleteName}"? This cannot be undone.`,
      confirmLabel: "Delete",
      variant: "destructive",
      onOpenChange: (open) => {
        if (!open) useVaultExplorerStore.getState().setDeleteConfirmOpen(false);
      },
      onConfirm: async () => {
        await confirmDeleteEntries();
      },
    });
    syncOverlay("delete-confirm", state.isDeleteConfirmOpen, () =>
      useVaultExplorerStore.getState().setDeleteConfirmOpen(false),
    );
  };
  store.add(useVaultExplorerStore.subscribe(syncDelete));
  syncDelete();

  // Image lightbox
  const lightbox: ImageLightboxHandle = mountImageLightbox({
    open: false,
    items: [],
    activeIndex: 0,
    onIndexChange: (index) =>
      useLightboxStore.getState().setActiveIndex(index),
    onClose: () => useLightboxStore.getState().closeLightbox(),
    onOpenSystem: (target) => {
      void openInSystem(target);
    },
    onCopyImage: (item) => {
      void clipboard?.copyImageFromUrl(item.url);
    },
  });
  store.add(() => lightbox.destroy());
  const syncLightbox = () => {
    const state = useLightboxStore.getState();
    lightbox.update({
      open: state.isOpen,
      items: state.items,
      activeIndex: state.activeIndex,
      sourceRect: state.sourceRect,
    });
    syncOverlay("lightbox", state.isOpen, () =>
      useLightboxStore.getState().closeLightbox(),
    );
  };
  store.add(useLightboxStore.subscribe(syncLightbox));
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
      mergeSettings(report.applied);
    },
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
