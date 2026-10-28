import { useCallback, useEffect, useLayoutEffect, useMemo, useState, Suspense } from "react";
import type { ComponentType } from "react";
import {
  IconLayoutSidebarRightCollapse,
  IconLayoutSidebarRightExpand,
} from "@tabler/icons-react";
import { viewRegistry, ViewServicesProvider } from "@workspace/views";
import type { ViewProps } from "@workspace/views";
import { HeaderBandRule } from "@workspace/ui/components/header-band";
import { Button } from "@workspace/ui/components/ui/button";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@workspace/ui/components/ui/tooltip";
import { CatchBoundary } from "@tanstack/react-router";

import {
  useTabsStore,
  PaneRenderer,
  TabDragGhost,
  findLeaf,
  getTabByPath,
} from "../features/tabs";
import type { ViewRenderContext } from "../features/tabs";

import {
  usePublishVaultUi,
  useRecentsTracking,
  useVaultTree,
  useWorkspace,
  useViewServices,
  useShellCommands,
  useGestures,
  LeafHeader,
  startEditorContextSync,
} from "../shared";
import { markInitialMountComplete } from "../shared/routerInvalidator";
import { useActiveNoteStore } from "../features/editor";
import type { UseVaultMutationsReturn } from "../features/vault";
import {
  createNoteFromQuery,
  findLinkTarget,
  openNote,
  revealFolder,
} from "../shared/workspaceActions";
import { DeferredView } from "./DeferredView";
import { usePreviewDeps } from "../shared/usePreviewDeps";
import { ttiMark } from "./tti";
import { setTaskContext } from "../features/tasks";
import { RenderProbe } from "../shared/benchmarks/reactProfile";
import { Ribbon } from "./Ribbon";
import { SideDock } from "./SideDock";
import { StatusBar } from "./StatusBar";
import { WindowControls } from "./WindowControls";
import { Overlays } from "./Overlays";
import { UnavailableView } from "./UnavailableView";
import { PaneTopBar } from "./PaneTopBar";

export interface WorkspaceLayoutProps {
  vaultPath: string;
  initialOpenFolders?: string[];
  mutations: UseVaultMutationsReturn;
}

export function WorkspaceLayout({
  vaultPath,
  initialOpenFolders,
  mutations,
}: WorkspaceLayoutProps) {
  useLayoutEffect(() => {
    ttiMark("shell_committed");
    markInitialMountComplete();
  }, []);
  const [mountOverlays, setMountOverlays] = useState(false);
  useEffect(() => {
    setMountOverlays(true);
  }, []);
  // The shell is the composition layer: it owns the one vault-tree instance and
  // the one controller, then publishes them for registry-mounted views.
  const tree = useVaultTree(initialOpenFolders);
  const activeNotePath = useActiveNoteStore((s) => s.activeNote?.path ?? null);
  const closeTabForWorkspace = useTabsStore((s) => s.closeTab);
  const editorInterface = useMemo(
    () => ({
      activeNote: activeNotePath
        ? {
            path: activeNotePath,
            name: useActiveNoteStore.getState().activeNote?.name ?? "",
          }
        : null,
      closeTab: closeTabForWorkspace,
    }),
    [activeNotePath, closeTabForWorkspace],
  );
  const workspace = useWorkspace({
    vaultPath,
    treeNodes: tree.treeNodes,
    visibleNodes: tree.visibleNodes,
    openFolder: tree.openFolder,
    toggleFolder: tree.toggleFolder,
    refreshTree: tree.refreshTree,
    openNote,
    mutations,
    editor: editorInterface,
  });
  // Same shape the deleted AppContext exposed, assembled here explicitly so
  // every field has an obvious owner.
  const ws = useMemo(
    () => ({
      ...tree,
      ...workspace,
      vaultPath,
      get activeNote() {
        return useActiveNoteStore.getState().activeNote;
      },
      get activeNoteBacklinks() {
        return useActiveNoteStore.getState().activeNoteBacklinks;
      },
      get activeNoteTab() {
        const activeNotePath = useActiveNoteStore.getState().activeNote?.path;
        if (!activeNotePath) return null;
        const s = useTabsStore.getState();
        const leaf = findLeaf(s.root, s.activePaneId);
        return leaf
          ? getTabByPath(leaf.tabGroup.tabIds, s.tabs, activeNotePath)
          : null;
      },
      findLinkTarget,
      revealFolder,
      openNote,
      createNoteFromQuery,
    }),
    [
      tree,
      workspace,
      vaultPath,
    ],
  );
  usePublishVaultUi(vaultPath, workspace);
  useRecentsTracking();
  const leftCollapsed = useTabsStore((s) => s.docks.left?.collapsed ?? false);
  const rightCollapsed = useTabsStore((s) => s.docks.right?.collapsed ?? true);
  const dockSetCollapsed = useTabsStore((s) => s.dockSetCollapsed);

  const activateTab = useTabsStore((s) => s.activateTab);
  const closeTab = useTabsStore((s) => s.closeTab);
  const togglePinTab = useTabsStore((s) => s.togglePinTab);
  const handleTabSelect = useCallback(
    (tabId: string) => activateTab(tabId),
    [activateTab],
  );
  const handleTabClose = useCallback(
    (tabId: string) => closeTab(tabId, { force: true }),
    [closeTab],
  );
  const handleTabPinToggle = togglePinTab;

  useShellCommands(ws);
  useGestures();
  const viewServices = useViewServices(ws);

  useEffect(() => {
    return startEditorContextSync();
  }, []);

  useEffect(() => {
    setTaskContext({
      getActivePath: () => useActiveNoteStore.getState().activeNote?.path ?? null,
    });
  }, []);
  const previewDeps = usePreviewDeps(ws, viewServices);

  // Stable render callback: it must NOT close over dock collapse state or any
  // other frequently-changing value, because `renderView` is a prop of every
  // memoized PaneRenderer. Anything captured here re-renders the whole pane
  // tree when it changes. Collapse state lives inside PaneTopBar instead.
  const renderTopBar = useCallback(
    (paneId: string) => (
      <PaneTopBar
        paneId={paneId}
        onSelectTab={handleTabSelect}
        onCloseTab={handleTabClose}
        onPinToggle={handleTabPinToggle}
      />
    ),
    [handleTabSelect, handleTabClose, handleTabPinToggle],
  );

  const renderView = useCallback(
    (ctx: ViewRenderContext) => {
      if (ctx.isStackedHeaderOnly) {
        return renderTopBar(ctx.paneId);
      }

      const tab = ctx.activeTab;
      if (!tab) return null;

      const view = viewRegistry.get(tab.viewType || "markdown");
      const isUnknownCustom =
        !view && Boolean(tab.viewType) && tab.viewType !== "markdown";
      const activeView = view ?? viewRegistry.get("markdown");
      const ViewComponent = isUnknownCustom
        ? () => <UnavailableView viewType={tab.viewType} />
        : activeView?.component;
      if (!ViewComponent) return null;
      const ViewPaneComponent = ViewComponent as ComponentType<ViewProps>;

      return (
        <div className="flex h-full min-h-0 flex-col">
          {!ctx.isStackedContent && renderTopBar(ctx.paneId)}
          <LeafHeader
            tab={tab}
            canRename={Boolean(activeView?.canRename)}
            canToggleMode={Boolean(activeView?.canToggleMode)}
            renameNote={ws.renameNote}
            onRevealFolder={ws.revealFolder}
          />
          <div
            className="relative flex min-h-0 flex-1 flex-col"
            data-basalt-pane-body=""
            data-pane-id={ctx.paneId}
          >
            <ViewServicesProvider services={viewServices}>
              <CatchBoundary
                getResetKey={() => `${tab.id}:${tab.viewMode ?? ""}`}
                errorComponent={({ error, reset }) => (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-8 text-center select-none bg-[var(--sat-surface-base)]">
                    <p className="text-xs font-medium text-[var(--sat-text-primary)]">
                      Failed to render view: {tab.title}
                    </p>
                    <p className="max-w-md truncate text-xs text-[var(--sat-state-error)] font-mono">
                      {error instanceof Error ? error.message : String(error)}
                    </p>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={reset}
                      className="text-xs"
                    >
                      Retry View
                    </Button>
                  </div>
                )}
              >
                <Suspense
                  fallback={
                    <div className="flex h-full w-full items-center justify-center text-[var(--sat-text-muted)] text-xs">
                      Loading…
                    </div>
                  }
                >
                  {tab.isDeferred ? (
                    <DeferredView tabId={tab.id} title={tab.title} />
                  ) : (
                    <ViewPaneComponent tab={tab} paneId={ctx.paneId} />
                  )}
                </Suspense>
              </CatchBoundary>
            </ViewServicesProvider>
          </div>
        </div>
      );
    },
    [
      viewServices,
      ws.renameNote,
      ws.revealFolder,
      renderTopBar,
    ],
  );

  // Primitive id only: subscribing to `s.root` would re-render the whole
  // layout subtree on every split/tab mutation (ADR-087).
  const rootId = useTabsStore((s) => s.root.id);

  return (
    <div className="relative flex flex-1 min-h-0 flex-col">
      {/* Permanent top-right window chrome (right sidebar toggle + window controls) */}
      <div className="absolute top-0 right-0 z-30 flex h-9 items-center pr-1 pointer-events-auto">
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="sat-ghost"
                size="icon"
                onClick={() => dockSetCollapsed("right", !rightCollapsed)}
                aria-label="Toggle right dock"
                aria-pressed={!rightCollapsed}
                className="h-8 w-8 self-center"
              >
                {rightCollapsed ? (
                  <IconLayoutSidebarRightExpand size={16} stroke={1.5} />
                ) : (
                  <IconLayoutSidebarRightCollapse size={16} stroke={1.5} />
                )}
              </Button>
            }
          />
          <TooltipContent side="bottom">
            <span>
              {rightCollapsed ? "Expand right dock" : "Collapse right dock"}
            </span>
          </TooltipContent>
        </Tooltip>
        <WindowControls className="h-full flex items-center" />
      </div>
      <div className="grid flex-1 min-h-0 grid-cols-[auto_auto_1fr_auto] grid-rows-[36px_1fr] pt-1">
        <RenderProbe id="chrome">
          <div className="col-start-1 row-span-full">
            <Ribbon
              dockOpen={!leftCollapsed}
              onToggleDock={() => dockSetCollapsed("left", !leftCollapsed)}
            />
          </div>
          <HeaderBandRule
            className="sat-header-band col-start-2 -col-end-1 row-start-1 self-end"
            data-tauri-drag-region=""
          />
        </RenderProbe>

        <RenderProbe id="dock-left">
          <SideDock side="left" className="col-start-2 row-span-full" />
        </RenderProbe>

        <RenderProbe id="panes">
          <div className="workspace-split mod-root col-start-3 row-span-full flex min-h-0 min-w-0 flex-col">
            <PaneRenderer nodeId={rootId} renderView={renderView} />
          </div>
        </RenderProbe>

        <RenderProbe id="dock-right">
          <SideDock side="right" className="col-start-4 row-span-full" />
        </RenderProbe>
      </div>

      {mountOverlays && (
        <Overlays
          contextMenu={ws.contextMenu}
          mutations={ws.mutations}
          controller={ws.controller}
          onConfirmDelete={ws.handleConfirmDeleteWithTabs}
          onSearchOpen={ws.openNote}
          onCreateNote={ws.createNoteFromQuery}
          previewDeps={previewDeps}
          taskModal={{
            getActivePath: () => useActiveNoteStore.getState().activeNote?.path ?? null,
          }}
          vaultPath={ws.vaultPath}
        />
      )}

      <TabDragGhost />
      <StatusBar />
    </div>
  );
}
