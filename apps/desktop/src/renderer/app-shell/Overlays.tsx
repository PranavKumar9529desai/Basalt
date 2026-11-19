import { basename } from "@workspace/ui";
import { ConfirmDialog } from "@workspace/ui/components/confirm-dialog";
import { RecoveryToast } from "@workspace/ui/components/recovery-toast";
import {
  FileTreeContextMenu,
  type CopyAsFormat,
  type FileTreeContextTargetKind,
} from "@workspace/ui/components/file-tree";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import type { OpenNoteOptions } from "@workspace/views";
import type { PreviewDeps } from "../features/search";
import { useSearchStore } from "../features/search";
import {
  useSettingsModalStore,
  useLiveThemePreviewStore,
} from "../features/settings";
import { useExportStore } from "../features/export";
import { useTemplatePickerStore } from "../features/templates";
import { useTaskModalStore } from "../features/tasks";
import {
  editorControllerRegistry,
  getComposerStep,
  getPendingPasteAs,
  subscribeComposerStep,
  subscribePasteAsPicker,
  useLightboxStore,
  visiblePasteWarnings,
} from "../features/editor";
import {
  PluginModalDialog,
  PluginNoticeContainer,
  PluginPromptDialog,
} from "../features/plugins";
import { IndexingProgressToast, useIndexingStore, useVaultModalStore } from "../features/vault";
import { ObsidianImportPrompt } from "../features/onboarding";
import { mergeSettings, useSetting } from "../features/settings";
import { useRecentsStore } from "../features/tabs";
import { useBookmarksStore } from "../features/bookmarks";
import { CommunityPluginProvider } from "../shared";
import { clipboardService } from "../shared/services/clipboardService";
import { openInSystem } from "../shared/actions/openEntry";
import { refreshTree } from "../shared/actions/workspaceActions";
// Overlay modals are lazy (ADR-013 move 3): none are visible at first paint,
// so their code (search UI, settings UI, dialog primitives) must not be in
// the startup bundle. Chunks load from disk in ~1ms on first open; we also
// idle-prefetch them after boot so even that latency disappears.
//
// IMPORTANT: import the COMPONENT module directly, not the feature barrel.
// Each barrel is also statically imported by boot code (store/initSettings/
// setTaskContext), and a dynamic import of an entry-resident module forces
// ALL of its re-exports into the entry chunk — which is how search UI,
// SettingsModal sections and the preview CodeMirror graph used to ride in.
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


interface TaskModalProps {
  getActivePath: () => string | null;
}

interface OverlaysProps {
  contextMenu: {
    isOpen: boolean;
    menuState: {
      anchor: { x: number; y: number } | null;
      target: {
        kind: FileTreeContextTargetKind;
        node?: { path: string; name?: string; kind?: string } | null;
      } | null;
    };
    closeMenu: () => void;
  };
  mutations: {
    isDeleteConfirmOpen: boolean;
    setDeleteConfirmOpen: (open: boolean) => void;
    pendingDeletePaths: string[];
    pendingDeleteName: string;
    isLoading: boolean;
  };
  controller: {
    isMultiSelectContextMenu: boolean;
    canPasteToMenuTarget: boolean;
    onMenuNewNote: () => void;
    onMenuNewFolder: () => void;
    onMenuCut: () => void;
    onMenuPaste: () => Promise<void>;
    onMenuRename: () => void;
    onMenuDelete: () => void;
    onCopyPath: () => Promise<void>;
    onCopyAs: (format: CopyAsFormat) => Promise<void>;
  };
  onConfirmDelete: () => void;
  onSearchOpen: (
    path: string,
    lineOrOptions?: number | OpenNoteOptions,
  ) => void;
  onCreateNote: (name: string) => Promise<boolean>;
  previewDeps: PreviewDeps;
  taskModal: TaskModalProps;
  vaultPath?: string;
}

export function Overlays({
  contextMenu,
  mutations,
  controller,
  onConfirmDelete,
  onSearchOpen,
  onCreateNote,
  previewDeps,
  taskModal,
  vaultPath,
}: OverlaysProps) {
  const isSearchOpen = useSearchStore((s) => s.isSearchOpen);
  const isSwitcherOpen = useSearchStore((s) => s.isSwitcherOpen);
  const isSettingsOpen = useSettingsModalStore((s) => s.isOpen);
  const isExportOpen = useExportStore((s) => s.isOpen);
  const isTemplatePickerOpen = useTemplatePickerStore((s) => s.isOpen);
  const isTaskModalOpen = useTaskModalStore((s) => s.isOpen);
  const isThemePickerOpen = useLiveThemePreviewStore((s) => s.isOpen);
  // A paste owns one surface: the chooser when it is ambiguous, otherwise the
  // warnings it produced (failed media, widget kept as Markdown).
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

  // Recents LRU (T4) — newest-first, persisted; the switcher shows these
  // while the query is empty. Read lazily so Overlays does not re-render
  // on every recents change.
  const getRecentPaths = useCallback(
    () => useRecentsStore.getState().paths,
    [],
  );

  const targetNode = contextMenu.menuState.target?.node;
  const isTargetBookmarked = useBookmarksStore((s) =>
    targetNode ? s.isPathBookmarked(targetNode.path) : false,
  );
  const handleBookmarkTarget = useCallback(() => {
    if (!targetNode) return;
    const type = targetNode.kind === "folder" ? "folder" : "file";
    void useBookmarksStore.getState().toggleBookmarkPath(targetNode.path, type);
  }, [targetNode]);
  const indexingSettled = useIndexingStore(
    (state) => !state.isIndexing || state.isComplete,
  );
  const isFileRecoveryOpen = useVaultModalStore((s) => s.isRecoveryOpen);
  const fileRecoveryPath = useVaultModalStore((s) => s.recoveryPath);
  const closeFileRecovery = useCallback((open: boolean) => {
    if (!open) useVaultModalStore.getState().closeRecovery();
  }, []);
  const [recoveredPath, setRecoveredPath] = useState<string | null>(null);
  const handleRecoveryRestored = useCallback((path: string) => {
    editorControllerRegistry.reloadPath(path);
    void refreshTree();
    setRecoveredPath(path);
  }, []);
  useEffect(() => {
    if (!recoveredPath) return;
    const timer = window.setTimeout(() => setRecoveredPath(null), 6000);
    return () => window.clearTimeout(timer);
  }, [recoveredPath]);
  return (
    <>
      <FileTreeContextMenu
        open={contextMenu.isOpen}
        anchor={contextMenu.menuState.anchor}
        targetKind={contextMenu.menuState.target?.kind ?? null}
        isMultiSelect={controller.isMultiSelectContextMenu}
        canPaste={controller.canPasteToMenuTarget}
        onOpenChange={(open) => {
          if (!open) contextMenu.closeMenu();
        }}
        onNewNote={controller.onMenuNewNote}
        onNewFolder={controller.onMenuNewFolder}
        onCut={controller.onMenuCut}
        onPaste={controller.onMenuPaste}
        onRename={controller.onMenuRename}
        onDelete={controller.onMenuDelete}
        onCopyPath={controller.onCopyPath}
        onCopyAs={controller.onCopyAs}
        onBookmark={targetNode?.path ? handleBookmarkTarget : undefined}
        isBookmarked={isTargetBookmarked}
      />

      <ConfirmDialog
        open={mutations.isDeleteConfirmOpen}
        onOpenChange={mutations.setDeleteConfirmOpen}
        title={
          mutations.pendingDeletePaths.length > 1
            ? "Delete selected items"
            : "Delete note"
        }
        description={
          mutations.pendingDeletePaths.length > 1
            ? `Permanently delete ${mutations.pendingDeletePaths.length} selected items? This cannot be undone.`
            : `Permanently delete "${mutations.pendingDeleteName}"? This cannot be undone.`
        }
        confirmLabel="Delete"
        variant="destructive"
        onConfirm={onConfirmDelete}
        isLoading={mutations.isLoading}
      />

      <Suspense fallback={null}>
        <CommandPalette />
        {isSearchOpen && (
          <SearchModal onOpen={onSearchOpen} previewDeps={previewDeps} />
        )}
        {isSwitcherOpen && (
          <QuickSwitcher
            onOpen={onSearchOpen}
            onCreate={onCreateNote}
            getRecentPaths={getRecentPaths}
            vaultName={vaultPath ? basename(vaultPath) : null}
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
            vaultName={vaultPath ? basename(vaultPath) : null}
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
              // `LightboxImage.url` is already resolved by the caller
              // (`resolveAsset` → file URL), so hand it straight to the opener.
              void openInSystem(target);
            }}
            onCopyImage={(item: { url: string }) => {
              void clipboardService.copyImageFromUrl(item.url);
            }}
          />
        )}
      </Suspense>

      <IndexingProgressToast />
      {recoveredPath && (
        <RecoveryToast
          fileName={basename(recoveredPath)}
          onOpen={() => {
            const path = recoveredPath;
            setRecoveredPath(null);
            onSearchOpen(path);
          }}
          onDismiss={() => setRecoveredPath(null)}
        />
      )}
      <ObsidianImportPrompt
        vaultPath={vaultPath}
        ready={vaultPath !== undefined}
        indexingSettled={indexingSettled}
        onApplied={(report) => mergeSettings(report.applied)}
      />
      <PluginNoticeContainer />
      <PluginModalDialog />
      <PluginPromptDialog />
    </>
  );
}
