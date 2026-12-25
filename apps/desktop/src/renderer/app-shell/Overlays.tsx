import { expectSuccess } from "@workspace/platform";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import type { OpenNoteOptions } from "@workspace/views";
import type {
  PreviewDeps,
  QuickSwitcherOpenOptions,
  SearchEventsLike,
} from "../features/search/types";
import { useSearch } from "../features/search";
import {
  useSettingsModalStore,
  useLiveThemePreviewStore,
} from "../features/settings";
import { useExportStore } from "../features/export";
import { useTemplatePickerStore } from "../features/templates";
import { useTaskModalStore } from "../features/tasks";
import {
  getEditorControllerRegistry,
  getComposerStep,
  getPendingPasteAs,
  subscribeComposerStep,
  subscribePasteAsPicker,
  useLightboxStore,
  visiblePasteWarnings,
} from "../features/editor";
import { usePluginsStore } from "../features/plugins";
import {
  useIndexingSnapshot,
  useVaultExplorerStore,
  useVaultModalStore,
  type IndexingSnapshotSource,
} from "../features/vault";
import { ObsidianImportPrompt } from "../features/onboarding";
import { mergeSettings, useSetting } from "../features/settings";
import type { RecentsModel } from "../shared/app";
import { CommunityPluginProvider } from "../shared";
import type { ClipboardService } from "../shared/services/clipboardService";
import { openInSystem } from "../shared/actions/openEntry";
import {
  confirmDeleteEntries,
  openNote,
  refreshTree,
} from "../shared/actions/workspaceActions";
import { getSharedEndpoints } from "../shared/session/bootTransport";
import type { OverlayHost, OverlayKind } from "./overlayHost";

// Overlay modals are lazy (ADR-043 move 3): none are visible at first paint,
// so their code (search UI, settings UI, dialog primitives) must not be in
// the startup bundle. Chunks load from disk in ~1ms on first open, with no
// idle prefetch. Import COMPONENT modules directly, not feature barrels.
const CommandPalette = lazy(() =>
  import("../features/editor/components/CommandPalette").then((m) => ({
    default: m.CommandPalette,
  })),
);
const QuickSwitcher = lazy(() =>
  import("../features/search/components/QuickSwitcher").then((m) => ({
    default: m.QuickSwitcher,
  })),
);
const SearchModal = lazy(() =>
  import("../features/search/components/SearchModal").then((m) => ({
    default: m.SearchModal,
  })),
);
const SettingsModal = lazy(() =>
  import("../features/settings/components/SettingsModal").then((m) => ({
    default: m.SettingsModal,
  })),
);
const ExportDialog = lazy(() =>
  import("../features/export/components/ExportDialog").then((m) => ({
    default: m.ExportDialog,
  })),
);
const TemplatePicker = lazy(() =>
  import("../features/templates/components/Picker").then((m) => ({
    default: m.TemplatePicker,
  })),
);
const CreateTaskModal = lazy(() =>
  import("../features/tasks/components/create-task-modal").then((m) => ({
    default: m.CreateTaskModal,
  })),
);
const PasteAsPicker = lazy(() =>
  import("../features/editor/components/PasteAsPicker").then((m) => ({
    default: m.PasteAsPicker,
  })),
);
const ComposerOverlay = lazy(() =>
  import("../features/editor/components/ComposerOverlay").then((m) => ({
    default: m.ComposerOverlay,
  })),
);
const ThemePickerModal = lazy(() =>
  import("../features/settings/components/ThemePickerModal").then((m) => ({
    default: m.ThemePickerModal,
  })),
);
const FileRecoveryModal = lazy(() =>
  import("../features/vault/components/FileRecoveryModal").then((m) => ({
    default: m.FileRecoveryModal,
  })),
);
const ImageLightbox = lazy(() =>
  import("@workspace/ui/components/lightbox").then((m) => ({
    default: m.ImageLightbox,
  })),
);
const DeleteConfirmDialog = lazy(() =>
  import("@workspace/ui/components/confirm-dialog").then((m) => ({
    default: m.ConfirmDialog,
  })),
);
const PluginModalDialog = lazy(() =>
  import("../features/plugins/components/PluginModalDialog").then((m) => ({
    default: m.PluginModalDialog,
  })),
);
const PluginPromptDialog = lazy(() =>
  import("../features/plugins/components/PluginPromptDialog").then((m) => ({
    default: m.PluginPromptDialog,
  })),
);
const PluginNoticeContainer = lazy(() =>
  import("../features/plugins/components/PluginNoticeContainer").then((m) => ({
    default: m.PluginNoticeContainer,
  })),
);

function useOverlayRegistration(
  overlayHost: OverlayHost | undefined,
  kind: OverlayKind,
  open: boolean,
  onEscape?: () => void,
): void {
  useEffect(() => {
    if (!overlayHost || !open) return;
    overlayHost.openOverlay({ id: kind, kind, onEscape });
    return () => {
      overlayHost.closeOverlay(kind);
    };
  }, [overlayHost, kind, open, onEscape]);
}

interface TaskModalProps {
  getActivePath: () => string | null;
}

interface OverlaysProps {
  onSearchOpen: (
    path: string,
    lineOrOptions?: number | OpenNoteOptions,
  ) => void;
  onCreateNote: (name: string) => Promise<boolean>;
  previewDeps: PreviewDeps;
  taskModal: TaskModalProps;
  vaultPath?: string;
  app?: {
    events: SearchEventsLike;
    search?: import("../shared/app").SearchClient;
    vault?: IndexingSnapshotSource | null;
    recents?: RecentsModel;
  } | null;
  clipboard?: ClipboardService;
  overlayHost?: OverlayHost;
}

/**
 * Lazy escape-root bridge for unconverted React modals only.
 * Every modal mounts solely while open, registers with `OverlayHost` for
 * unified stack/focus/Escape/vault-switch reset management, and native HUDs
 * (indexing, zoom, recovery, notices) live directly on `OverlayHost`.
 */
export function Overlays({
  onSearchOpen,
  onCreateNote,
  previewDeps,
  taskModal,
  vaultPath,
  app,
  clipboard,
  overlayHost,
}: OverlaysProps) {
  const isSearchOpen = useSearch(app?.search, (s) => s.isSearchOpen, false);
  const isSwitcherOpen = useSearch(app?.search, (s) => s.isSwitcherOpen, false);
  const isSettingsOpen = useSettingsModalStore((s) => s.isOpen);
  const isExportOpen = useExportStore((s) => s.isOpen);
  const isTemplatePickerOpen = useTemplatePickerStore((s) => s.isOpen);
  const isTaskModalOpen = useTaskModalStore((s) => s.isOpen);
  const isThemePickerOpen = useLiveThemePreviewStore((s) => s.isOpen);
  const [hasPasteAs, setHasPasteAs] = useState(
    () => Boolean(getPendingPasteAs()) || visiblePasteWarnings().length > 0,
  );
  const showPasteProvenance = useSetting("pasteShowProvenance");
  const [hasComposerStep, setHasComposerStep] = useState(() =>
    Boolean(getComposerStep()),
  );
  const isLightboxOpen = useLightboxStore((s) => s.isOpen);
  const lightboxItems = useLightboxStore((s) => s.items);
  const lightboxIndex = useLightboxStore((s) => s.activeIndex);
  const setLightboxIndex = useLightboxStore((s) => s.setActiveIndex);
  const closeLightbox = useLightboxStore((s) => s.closeLightbox);
  const hasPluginModal = usePluginsStore((s) => s.activeModal !== null);
  const hasPluginPrompt = usePluginsStore((s) => s.pendingPrompt !== null);
  const hasPluginNotices = usePluginsStore((s) => s.notices.length > 0);

  const isDeleteConfirmOpen = useVaultExplorerStore(
    (s) => s.isDeleteConfirmOpen,
  );
  const setDeleteConfirmOpen = useVaultExplorerStore(
    (s) => s.setDeleteConfirmOpen,
  );
  const pendingDeletePaths = useVaultExplorerStore((s) => s.pendingDeletePaths);
  const pendingDeleteName = useVaultExplorerStore((s) => s.pendingDeleteName);
  const indexingSnapshot = useIndexingSnapshot(app?.vault);
  const indexingSettled = !indexingSnapshot.isIndexing;
  const isFileRecoveryOpen = useVaultModalStore((s) => s.isRecoveryOpen);
  const fileRecoveryPath = useVaultModalStore((s) => s.recoveryPath);
  const closeFileRecovery = useCallback((open: boolean) => {
    if (!open) useVaultModalStore.getState().closeRecovery();
  }, []);

  useEffect(() => {
    return subscribePasteAsPicker(() => {
      setHasPasteAs(
        Boolean(getPendingPasteAs()) || visiblePasteWarnings().length > 0,
      );
    });
  }, []);

  useEffect(() => {
    return subscribeComposerStep(() => {
      setHasComposerStep(Boolean(getComposerStep()));
    });
  }, []);

  // Register open React modal leaves with host-owned OverlayHost.
  useOverlayRegistration(
    overlayHost,
    "delete-confirm",
    isDeleteConfirmOpen,
    useCallback(() => setDeleteConfirmOpen(false), [setDeleteConfirmOpen]),
  );
  useOverlayRegistration(overlayHost, "search", isSearchOpen);
  useOverlayRegistration(overlayHost, "quick-switcher", isSwitcherOpen);
  useOverlayRegistration(
    overlayHost,
    "settings",
    isSettingsOpen,
    useCallback(() => useSettingsModalStore.getState().close(), []),
  );
  useOverlayRegistration(overlayHost, "export", isExportOpen);
  useOverlayRegistration(overlayHost, "template-picker", isTemplatePickerOpen);
  useOverlayRegistration(overlayHost, "create-task", isTaskModalOpen);
  useOverlayRegistration(overlayHost, "paste-as", hasPasteAs);
  useOverlayRegistration(overlayHost, "composer", hasComposerStep);
  useOverlayRegistration(overlayHost, "theme-picker", isThemePickerOpen);
  useOverlayRegistration(
    overlayHost,
    "file-recovery",
    isFileRecoveryOpen,
    useCallback(() => useVaultModalStore.getState().closeRecovery(), []),
  );
  useOverlayRegistration(overlayHost, "lightbox", isLightboxOpen, closeLightbox);
  useOverlayRegistration(overlayHost, "plugin-modal", hasPluginModal);
  useOverlayRegistration(overlayHost, "plugin-prompt", hasPluginPrompt);

  const getRecentPaths = useCallback(
    () => [...(app?.recents?.paths ?? [])],
    [app],
  );

  const createSwitcherNote = useCallback(
    async (name: string, options?: QuickSwitcherOpenOptions) => {
      const mode = options?.mode ?? "current";
      if (mode === "current") return onCreateNote(name);
      const query = name.trim();
      if (!query) return false;
      try {
        const result = await getSharedEndpoints().queries
          .create_note({ name: query, parent: null })
          .then(expectSuccess);
        if (!result) return false;
        await refreshTree();
        void openNote(result.path, { mode });
        return true;
      } catch (err) {
        console.error("[Overlays] create_note failed:", err);
        return false;
      }
    },
    [onCreateNote],
  );

  const handleRecoveryRestored = useCallback(
    (path: string) => {
      getEditorControllerRegistry()?.reloadPath(path);
      void refreshTree();
      overlayHost?.notices.showRecoveryRestored(path);
    },
    [overlayHost],
  );

  return (
    <>
      <Suspense fallback={null}>
        {isDeleteConfirmOpen && (
          <DeleteConfirmDialog
            open={isDeleteConfirmOpen}
            onOpenChange={setDeleteConfirmOpen}
            title={
              pendingDeletePaths.length > 1
                ? "Delete selected items"
                : "Delete note"
            }
            description={
              pendingDeletePaths.length > 1
                ? `Permanently delete ${pendingDeletePaths.length} selected items? This cannot be undone.`
                : `Permanently delete "${pendingDeleteName}"? This cannot be undone.`
            }
            confirmLabel="Delete"
            variant="destructive"
            onConfirm={confirmDeleteEntries}
          />
        )}
        <CommandPalette />
        {isSearchOpen && (
          <SearchModal onOpen={onSearchOpen} previewDeps={previewDeps} app={app} />
        )}
        {isSwitcherOpen && (
          <QuickSwitcher
            search={app?.search}
            onOpen={onSearchOpen}
            onCreate={createSwitcherNote}
            getRecentPaths={getRecentPaths}
          />
        )}
        {isSettingsOpen && (
          <CommunityPluginProvider>
            <SettingsModal />
          </CommunityPluginProvider>
        )}
        {isExportOpen && <ExportDialog previewDeps={previewDeps} />}
        {isTemplatePickerOpen && <TemplatePicker />}
        {isTaskModalOpen && (
          <CreateTaskModal getActivePath={taskModal.getActivePath} />
        )}
        {hasPasteAs && <PasteAsPicker showProvenance={showPasteProvenance} />}
        {hasComposerStep && <ComposerOverlay />}
        {isThemePickerOpen && <ThemePickerModal />}
        {isFileRecoveryOpen && (
          <FileRecoveryModal
            open={isFileRecoveryOpen}
            onOpenChange={closeFileRecovery}
            initialPath={fileRecoveryPath}
            onRestored={handleRecoveryRestored}
          />
        )}
        {isLightboxOpen && (
          <ImageLightbox
            open={isLightboxOpen}
            items={lightboxItems}
            activeIndex={lightboxIndex}
            onIndexChange={setLightboxIndex}
            onClose={closeLightbox}
            onOpenSystem={(target: string) => {
              void openInSystem(target);
            }}
            onCopyImage={(item: { url: string }) => {
              void clipboard?.copyImageFromUrl(item.url);
            }}
          />
        )}
        {hasPluginNotices && <PluginNoticeContainer />}
        {hasPluginModal && <PluginModalDialog />}
        {hasPluginPrompt && <PluginPromptDialog />}
      </Suspense>

      <Suspense fallback={null}>
        <ObsidianImportPrompt
          vaultPath={vaultPath}
          ready={vaultPath !== undefined}
          indexingSettled={indexingSettled}
          onApplied={(report) => mergeSettings(report.applied)}
        />
      </Suspense>
    </>
  );
}
