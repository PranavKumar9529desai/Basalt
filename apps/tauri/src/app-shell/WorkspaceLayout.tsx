import { useCallback, useEffect, useLayoutEffect, Suspense } from "react";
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

import {
  useTabsStore,
  TabsBar,
  PaneRenderer,
  TabDragGhost,
} from "../features/tabs";
import type { ViewRenderContext } from "../features/tabs";

import {
  useAppContext,
  useViewServices,
  useShellCommands,
  useGestures,
  LeafHeader,
  startEditorContextSync,
} from "../shared";
import { DeferredView } from "./DeferredView";
import { usePreviewDeps } from "../shared/usePreviewDeps";
import { ttiMark } from "./tti";
import { setTaskContext } from "../features/tasks";
import { RenderProbe } from "../shared/benchmarks/reactProfile";
import { Ribbon } from "./Ribbon";
import { SideDock } from "./SideDock";
import { StatusBar } from "./StatusBar";
import { WindowControls, isWindowsPlatform, isMacPlatform } from "./WindowControls";
import { Overlays } from "./Overlays";
import { UnavailableView } from "./UnavailableView";

export function WorkspaceLayout() {
  useLayoutEffect(() => ttiMark("shell_committed"), []);
  const ws = useAppContext();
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
    startEditorContextSync();
  }, []);

  const activePath = ws.activeNote?.path ?? null;
  useEffect(() => {
    setTaskContext({ getActivePath: () => activePath });
  }, [activePath]);
  const previewDeps = usePreviewDeps(ws, viewServices);

  const renderView = useCallback(
    (ctx: ViewRenderContext) => {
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
          <div className="relative min-w-0 shrink-0">
            <TabsBar
              paneId={ctx.paneId}
              onSelectTab={handleTabSelect}
              onCloseTab={handleTabClose}
              onPinToggle={handleTabPinToggle}
              leftSlot={
                isMacPlatform() && leftCollapsed ? (
                  <div className="w-[34px] shrink-0" data-tauri-drag-region="" aria-hidden="true" />
                ) : null
              }
              rightSlot={
                <div className="flex items-center">
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          type="button"
                          variant="sat-ghost"
                          size="icon"
                          onClick={() =>
                            dockSetCollapsed("right", !rightCollapsed)
                          }
                          aria-label="Toggle right dock"
                          aria-pressed={!rightCollapsed}
                          className="h-8 w-8 self-center"
                        >
                          {rightCollapsed ? (
                            <IconLayoutSidebarRightExpand
                              size={16}
                              stroke={1.5}
                            />
                          ) : (
                            <IconLayoutSidebarRightCollapse
                              size={16}
                              stroke={1.5}
                            />
                          )}
                        </Button>
                      }
                    />
                    <TooltipContent side="bottom">
                      <span>
                        {rightCollapsed
                          ? "Expand right dock"
                          : "Collapse right dock"}
                      </span>
                    </TooltipContent>
                  </Tooltip>
                  {isWindowsPlatform() && rightCollapsed ? (
                    <div className="w-[138px] shrink-0" aria-hidden="true" />
                  ) : null}
                </div>
              }
            />
            <HeaderBandRule className="absolute inset-x-0 bottom-0" />
          </div>
          <LeafHeader
            tab={tab}
            canRename={Boolean(activeView?.canRename)}
            canToggleMode={Boolean(activeView?.canToggleMode)}
            renameNote={ws.renameNote}
          />
          <div
            className="relative flex min-h-0 flex-1 flex-col"
            data-basalt-pane-body=""
            data-pane-id={ctx.paneId}
          >
            <ViewServicesProvider services={viewServices}>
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
            </ViewServicesProvider>
          </div>
        </div>
      );
    },
    [
      viewServices,
      ws.renameNote,
      handleTabSelect,
      handleTabClose,
      handleTabPinToggle,
      leftCollapsed,
      rightCollapsed,
      dockSetCollapsed,
    ],
  );

  const root = useTabsStore((s) => s.root);

  return (
    <div className="relative flex flex-1 min-h-0 flex-col">
      <WindowControls />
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
          <div className="col-start-3 row-span-full flex min-h-0 min-w-0 flex-col">
            <PaneRenderer node={root} renderView={renderView} />
          </div>
        </RenderProbe>

        <RenderProbe id="dock-right">
          <SideDock side="right" className="col-start-4 row-span-full" />
        </RenderProbe>
      </div>

      <Overlays
        contextMenu={ws.contextMenu}
        mutations={ws.mutations}
        controller={ws.controller}
        onConfirmDelete={ws.handleConfirmDeleteWithTabs}
        onSearchOpen={ws.openNote}
        onCreateNote={ws.createNoteFromQuery}
        previewDeps={previewDeps}
        taskModal={{
          getActivePath: () => ws.activeNote?.path ?? null,
        }}
        vaultPath={ws.vaultPath}
      />

      <TabDragGhost />
      <StatusBar />
    </div>
  );
}
