/**
 * Shell — Pure workspace layout.
 *
 * Architecture: This component is responsible ONLY for composing the
 * visual layout of the workspace. Cross-feature state lives in
 * AppProvider (the "app context" views consume); views are
 * registered in registrations.ts and rendered by generic SideDocks
 * (ADR-011) — this file imports no feature panel directly.
 *
 * All initialization is owned by Boot (parent). This component
 * receives boot as a prop solely to seed the provider and to gate the
 * first-run splash.
 */

import { viewRegistry, ViewServicesProvider, type ViewProps } from "@workspace/views";
import { HeaderBandRule } from "@workspace/ui/components/header-band";

import {
  IconLayoutSidebarRightCollapse,
  IconLayoutSidebarRightExpand,
} from "@tabler/icons-react";
import { Button } from "@workspace/ui/components/ui/button";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@workspace/ui/components/ui/tooltip";
import { useCallback, useEffect, useLayoutEffect, Suspense, type ComponentType } from "react";

import {
  useTabsStore,
  TabsBar,
  PaneRenderer,
  TabDragGhost,
  type ViewRenderContext,
} from "../features/tabs";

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
import { DeferredView } from "./DeferredView";
import { usePreviewDeps } from "../shared/usePreviewDeps";
import { ttiMark } from "./tti";
import { setTaskContext } from "../features/tasks";
import { RenderProbe } from "../shared/benchmarks/reactProfile";
import { Ribbon } from "./Ribbon";
import { SideDock } from "./SideDock";
import { StatusBar } from "./StatusBar";
import { WindowControls, isWindowsPlatform } from "./WindowControls";
import "./registrations";
import { Overlays } from "./Overlays";
import { UnavailableView } from "./UnavailableView";

interface ShellProps {
  boot: BootResult;
}

export function Shell({ boot }: ShellProps) {
  const mutations = useVaultMutations();
  const {
    isIndexing,
    status,
    pickAndSetVault,
    createNewVault,
    getDefaultVaultParent,
    pickVaultParent,
  } = mutations;

  if (!boot.vault_path) {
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
      vaultPath={boot.vault_path}
      initialTree={boot.tree}
      initialOpenFolders={boot.workspace?.treeExpandedFolders as string[] | undefined}
      mutations={mutations}
    >
      <Workspace />
    </AppProvider>
  );
}

function Workspace() {
  // TTI: React has committed the workspace DOM (pre-paint). Splits the
  // "boot resolved → painted" gap into render+commit vs effects+frame cost.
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

  // Derive keybinding contexts (editorFocused) from the active-editor
  // authority — single owner, so pane churn can't leave stale flags.
  // Also: pull the editor/table command registrations (and, in bench builds,
  // the dev benchmark harness) off the boot critical path. They register via
  // side effects when their chunk evaluates; the palette cannot open before
  // first paint, so registration in the post-paint window is invisible.
  useEffect(() => {
    startEditorContextSync();
    void import("../shared/commands/editorCommands");
    void import("../shared/commands/tableCommands");
    void import("../features/tasks/lib/commands");
    void import("../features/templates/lib/commands");
    if (import.meta.env.DEV || __VITE_BENCH__) {
      void import("../shared/commands/devBenchmarks");
    }
  }, []);

  // Tasks feature resolves the active note path outside React (commands).
  // Re-inject whenever the active note changes so closures stay fresh.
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
      const isUnknownCustom = !view && Boolean(tab.viewType) && tab.viewType !== "markdown";
      const activeView = view ?? viewRegistry.get("markdown");
      const ViewComponent = isUnknownCustom
        ? () => <UnavailableView viewType={tab.viewType} />
        : activeView?.component;
      if (!ViewComponent) return null;
      const ViewPaneComponent = ViewComponent as ComponentType<ViewProps>;

      return (
        <div className="flex h-full min-h-0 flex-col">
          {/* Per-pane hairline: the shell's HeaderBandRule only covers grid
              row 1, so panes in rows below the split need their own line.
              Top-row panes overlap it exactly (same pixel, same color). */}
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
            vaultPath={ws.vaultPath}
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
      ws.vaultPath,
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
        {/* Disjoint render probes (ADR-045 attribution): sibling wrappers,
            never nested, so per-region commit sums compose. Transparent to
            layout — <Profiler> adds no DOM node. */}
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
