import {
  Suspense,
  useCallback,
  useLayoutEffect,
  type ComponentType,
} from "react";
import { CatchBoundary } from "@tanstack/react-router";
import { commandService } from "@workspace/commands";
import { Button } from "@workspace/ui/components/ui/button";
import { EmptyState } from "@workspace/ui/components/empty-state";
import { WorkspaceFrame } from "@workspace/ui/components/workspace-frame";
import { viewRegistry, type ViewProps } from "@workspace/views";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.2d): import the defining tags component only; the barrel re-exports TagDialogs which pulls ui-popup into the boot graph
import { TagColorStyles } from "../features/tags/components/TagColorStyles";
import {
  PaneRenderer,
  TabDragGhost,
  useTabsStore,
  type ViewRenderContext,
} from "../features/tabs";
import { LeafHeader, useGestures } from "../shared";
import { usePreviewDeps } from "../shared/hooks/usePreviewDeps";
import {
  createNoteFromQuery,
  openNote,
  renameTabNote,
  revealFolder,
} from "../shared/actions/workspaceActions";
import { RenderProbe } from "../shared/benchmarks/reactProfile";
import { getActiveNote } from "../shared/hooks/useActiveNote";
import { markInitialMountComplete } from "../shared/services/routerInvalidator";
import { workbenchServices } from "../shared/session/workbenchServices";
import { DeferredView } from "./DeferredView";
import { Overlays } from "./Overlays";
import { PaneTopBar } from "./PaneTopBar";
import { Ribbon } from "./Ribbon";
import { SideDock } from "./SideDock";
import { StatusBar } from "./StatusBar";
import { ttiMark } from "./tti";
import { UnavailableView } from "./UnavailableView";
import { WindowControls } from "./WindowControls";

export interface WorkspaceProps {
  vaultPath: string;
}

export function Workspace({ vaultPath }: WorkspaceProps) {
  useLayoutEffect(() => {
    ttiMark("shell_committed");
    markInitialMountComplete();
  }, []);

  useGestures();
  const previewDeps = usePreviewDeps(workbenchServices);

  const activateTab = useTabsStore((s) => s.activateTab);
  const closeTab = useTabsStore((s) => s.closeTab);
  const handleTabSelect = useCallback(
    (tabId: string) => activateTab(tabId),
    [activateTab],
  );
  const handleTabClose = useCallback(
    (tabId: string) => closeTab(tabId, { force: true }),
    [closeTab],
  );

  const renderTopBar = useCallback(
    (paneId: string) => (
      <PaneTopBar
        paneId={paneId}
        onSelectTab={handleTabSelect}
        onCloseTab={handleTabClose}
      />
    ),
    [handleTabSelect, handleTabClose],
  );

  const renderView = useCallback(
    (ctx: ViewRenderContext) => {
      if (ctx.isStackedHeaderOnly) {
        return renderTopBar(ctx.paneId);
      }

      const tab = ctx.activeTab;
      if (!tab) {
        return (
          <div className="flex h-full min-h-0 flex-col">
            {renderTopBar(ctx.paneId)}
            <div className="min-h-0 flex-1">
              <EmptyState
                title="No file is open"
                description="Open a note with the quick switcher, or choose one from the file explorer."
                actions={
                  <Button
                    type="button"
                    onClick={() => commandService.execute("switcher:open")}
                  >
                    Open note
                  </Button>
                }
              />
            </div>
          </div>
        );
      }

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
          {!tab.path.startsWith("folder://") && (
            <LeafHeader
              tab={tab}
              canRename={Boolean(activeView?.canRename)}
              canToggleMode={Boolean(activeView?.canToggleMode)}
              renameNote={renameTabNote}
              onRevealFolder={revealFolder}
            />
          )}
          <div
            className="relative flex min-h-0 flex-1 flex-col"
            data-basalt-pane-body=""
            data-pane-id={ctx.paneId}
          >
            <CatchBoundary
              getResetKey={() => `${tab.id}:${tab.viewMode ?? ""}`}
              errorComponent={({ error, reset }) => (
                <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-8 text-center select-none bg-[var(--sat-surface-1)]">
                  <p className="sat-type-compact font-medium text-[var(--sat-text-primary)]">
                    Failed to render view: {tab.title}
                  </p>
                  <p className="max-w-md truncate sat-type-compact text-[var(--sat-state-danger)] font-mono">
                    {error instanceof Error ? error.message : String(error)}
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={reset}
                    className="sat-type-compact"
                  >
                    Retry View
                  </Button>
                </div>
              )}
            >
              <Suspense
                fallback={
                  <div className="flex h-full w-full items-center justify-center text-[var(--sat-text-muted)] sat-type-compact">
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
          </div>
        </div>
      );
    },
    [renderTopBar],
  );

  // Primitive id only: subscribing to `s.root` would re-render the whole
  // layout subtree on every split/tab mutation (ADR-043).
  const rootId = useTabsStore((s) => s.root.id);

  return (
    <WorkspaceFrame
      captions={<WindowControls className="h-full flex items-center" />}
      ribbon={
        <RenderProbe id="chrome">
          <Ribbon />
        </RenderProbe>
      }
      leftDock={
        <RenderProbe id="dock-left">
          <SideDock side="left" />
        </RenderProbe>
      }
      panes={
        <RenderProbe id="panes">
          <div className="workspace-split mod-root flex min-h-0 min-w-0 flex-1 flex-col">
            <PaneRenderer nodeId={rootId} renderView={renderView} />
          </div>
        </RenderProbe>
      }
      rightDock={
        <RenderProbe id="dock-right">
          <SideDock side="right" />
        </RenderProbe>
      }
      statusBar={<StatusBar />}
    >
      <TagColorStyles />
      <Overlays
        onSearchOpen={openNote}
        onCreateNote={createNoteFromQuery}
        previewDeps={previewDeps}
        taskModal={{
          getActivePath: () => getActiveNote()?.path ?? null,
        }}
        vaultPath={vaultPath}
      />
      <TabDragGhost />
    </WorkspaceFrame>
  );
}
