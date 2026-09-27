import { ConfirmDialog } from "@workspace/ui/components/confirm-dialog";
import {
  FileTreeContextMenu,
  type CopyAsFormat,
  type FileTreeContextTargetKind,
} from "@workspace/ui/components/file-tree";
import { lazy, Suspense, useCallback } from "react";
import type { PreviewDeps } from "../features/search";
import {
  PluginModalDialog,
  PluginNoticeContainer,
  PluginPromptDialog,
} from "../features/plugins";
import { IndexingProgressToast } from "../features/vault";
import { findLeaf, useTabsStore } from "../features/tabs";
import { CommunityPluginProvider } from "../shared";

// Overlay modals are lazy (ADR-020 move 3): none are visible at first paint,
// so their code (search UI, settings UI, dialog primitives) must not be in
// the startup bundle. Chunks load from disk in ~1ms on first open; we also
// idle-prefetch them after boot so even that latency disappears.
//
// IMPORTANT: import the COMPONENT module directly, not the feature barrel.
// Each barrel is also statically imported by boot code (store/initSettings/
// setTaskContext), and a dynamic import of an entry-resident module forces
// ALL of its re-exports into the entry chunk — which is how QuickSwitcher,
// SettingsModal sections and the preview CodeMirror graph used to ride in.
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
const ThemePickerModal = lazy(() =>
  import("../features/settings/components/ThemePickerModal").then((m) => ({
    default: m.ThemePickerModal,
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
      target: { kind: FileTreeContextTargetKind } | null;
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
    lineOrOptions?: number | { line?: number; split?: boolean },
  ) => void;
  onCreateNote: (name: string) => Promise<boolean>;
  previewDeps: PreviewDeps;
  taskModal: TaskModalProps;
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
}: OverlaysProps) {
  const getRecentPaths = useCallback(() => {
    const s = useTabsStore.getState();
    const paths: string[] = [];
    const activeLeaf = findLeaf(s.root, s.activePaneId);
    const activeTabId = activeLeaf?.tabGroup.activeTabId;
    const activeTab = activeTabId ? s.tabs[activeTabId] : undefined;
    if (activeTab?.path) {
      paths.push(activeTab.path);
    }
    for (const tab of Object.values(s.tabs)) {
      if (tab.path && !paths.includes(tab.path)) {
        paths.push(tab.path);
      }
      if (tab.history) {
        for (let i = tab.history.length - 1; i >= 0; i--) {
          const hPath = tab.history[i]?.path;
          if (hPath && !paths.includes(hPath)) {
            paths.push(hPath);
          }
        }
      }
    }
    return paths;
  }, []);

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
        <SearchModal onOpen={onSearchOpen} previewDeps={previewDeps} />
        <QuickSwitcher
          onOpen={onSearchOpen}
          onCreate={onCreateNote}
          getRecentPaths={getRecentPaths}
        />
        <CommunityPluginProvider>
          <SettingsModal />
        </CommunityPluginProvider>
        <ExportDialog previewDeps={previewDeps} />
        <TemplatePicker />
        <CreateTaskModal getActivePath={taskModal.getActivePath} />
        <PasteAsPicker />
        <ThemePickerModal />
      </Suspense>

      <IndexingProgressToast />
      <PluginNoticeContainer />
      <PluginModalDialog />
      <PluginPromptDialog />
    </>
  );
}
