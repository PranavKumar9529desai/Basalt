/**
 * WorkspaceShell — Unified Entry Layout Shell (ADR-077).
 *
 * Collapses the historical 5-layer trampoline (Boot -> Shell -> Workspace) into
 * a single declarative workspace layout component. Consumes boot data directly
 * from the streaming route loader, manages workspace persistence and TTI frame
 * instrumentation, and hosts the top-level workbench grid.
 */

import { useCallback, useEffect, useLayoutEffect, Suspense } from "react";
import type { ComponentType } from "react";
import { useLoaderData } from "@tanstack/react-router";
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

import { useVaultMutations, VaultSplash } from "../features/vault";
import type { BootResult } from "../features/vault";
import {
  AppProvider,
  useAppContext,
  useViewServices,
  useShellCommands,
  useGestures,
  LeafHeader,
  startEditorContextSync,
} from "../shared";
import { useWorkspacePersistence } from "../shared/workspacePersistence";
import { DeferredView } from "./DeferredView";
import { usePreviewDeps } from "../shared/usePreviewDeps";
import { ttiMark, forceLayoutFlush, writeTtiReport } from "./tti";
import { scheduleDeferredPreloads } from "./deferred";
import { setTaskContext } from "../features/tasks";
import { RenderProbe } from "../shared/benchmarks/reactProfile";
import { Ribbon } from "./Ribbon";
import { SideDock } from "./SideDock";
import { StatusBar } from "./StatusBar";
import { WindowControls, isWindowsPlatform } from "./WindowControls";
import "./registrations";
import { Overlays } from "./Overlays";
import { UnavailableView } from "./UnavailableView";

export interface WorkspaceShellProps {
  boot?: BootResult;
}

export function WorkspaceShell({ boot: propBoot }: WorkspaceShellProps = {}) {
  const loaderData = useLoaderData({ strict: false }) as
    | { boot?: BootResult }
    | undefined;
  const boot = propBoot ?? loaderData?.boot;

  // Debounced save-back of the unified workspace snapshot (tabs, tree, pins, graph).
  useWorkspacePersistence();

  // TTI instrumentation & frame profiling
  useEffect(() => {
    if (!boot) return;

    ttiMark("mount_effect");
    ttiMark("show_resolved");

    let probe1 = 0;
    let probe2 = 0;
    probe1 = window.setTimeout(() => {
      ttiMark("frame1_task0");
      probe2 = window.setTimeout(() => ttiMark("frame1_task1"), 0);
    }, 0);

    const rafIds: number[] = [];
    let frame = 0;
    const step = () => {
      ttiMark(`raf_frame${frame + 1}`);
      if (frame === 0) {
        ttiMark("frame1_start");
        forceLayoutFlush();
        ttiMark("frame1_layout");
        ttiMark("workspace_painted");

        // Declarative preloading for deferred commands and modal overlays (ADR-077)
        scheduleDeferredPreloads();
      }
      frame += 1;
      if (frame < 5) rafIds.push(requestAnimationFrame(step));
      else if (frame === 5) {
        void writeTtiReport({
          status: boot.status,
          note_count: boot.note_count,
          timings: boot.timings,
        });
      }
    };
    rafIds.push(requestAnimationFrame(step));

    return () => {
      window.clearTimeout(probe1);
      window.clearTimeout(probe2);
      for (const id of rafIds) cancelAnimationFrame(id);
    };
  }, [boot]);

  const mutations = useVaultMutations();
  const {
    isIndexing,
    status,
    pickAndSetVault,
    createNewVault,
    getDefaultVaultParent,
    pickVaultParent,
  } = mutations;

  if (!boot || !boot.vault_path) {
    return (
      <VaultSplash
        isIndexing={isIndexing}
        status={status}
        onOpenVault={pickAndSetVault}
        onCreateVaultSubmit={createNewVault}
        onPickParentPath={pickVaultParent}
        getDefaultParentPath={getDefaultVaultParent}
      />
    );
  }

  return (
    <AppProvider
      key={boot.vault_path}
      vaultPath={boot.vault_path}
      initialTree={boot.tree ?? []}
      initialOpenFolders={boot.workspace?.treeExpandedFolders}
      mutations={mutations}
    >
      <WorkspaceLayout />
    </AppProvider>
  );
}

function WorkspaceLayout() {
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
            className="col-start-2 -col-end-1 row-start-1 self-end"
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
