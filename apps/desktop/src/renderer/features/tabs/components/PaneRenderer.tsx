import { memo, useCallback, useMemo, type ReactNode } from "react";
import { useShallow } from "zustand/react/shallow";
import type { ViewTabInfo } from "@workspace/views";
import type { LeafNode, PaneId, TabModel, TabRuntimeState, TabWithRuntime } from "../types";
import { projectTabModel } from "../lib/tabRuntime";
import { useProjectedTab } from "../hooks/useProjectedTab";
import { useTabsStore } from "../store";
import { findNode } from "../lib/layoutTree";
import { useTabDnDActions } from "../hooks/useTabDnD";
import { SplitPane } from "./SplitPane";
import { EdgeDropZones } from "./EdgeDropZones";
import { StackedTabsContainer } from "./StackedTabsContainer";

export interface ViewRenderContext {
  paneId: PaneId;
  activeTabId: string | null;
  activeTab: ViewTabInfo | null;
  markTabDirty: (tabId: string, dirty: boolean) => void;
  isStackedContent?: boolean;
  isStackedHeaderOnly?: boolean;
}

export interface PaneRendererProps {
  /** Id of the node this pane renders. Selecting by id (never the whole tree)
   *  keeps a sibling's mutation from re-rendering this subtree. */
  nodeId: PaneId;
  renderView: (context: ViewRenderContext) => ReactNode;
}

/**
 * Recursive renderer for the split pane layout tree (ADR-043).
 *
 * - LeafNode: renders a tab group via `renderLeaf`
 * - SplitNode: renders a SplitPane with children
 *
 * `useTabDnD` is hoisted here: the drag payload and "is dragging" flag must be
 * shared by every leaf (source pane, drop panes, edge-drop zones), so a single
 * instance arms the whole tree. Drag starts in `TabStrip`, drops elsewhere.
 */
export const PaneRenderer = memo(function PaneRenderer({
  nodeId,
  renderView,
}: PaneRendererProps) {
  const resizeSplit = useTabsStore((state) => state.resizeSplit);
  // Identity-preserving lookup: unchanged subtrees keep their reference, so
  // editing one pane does not notify its siblings.
  const node = useTabsStore((state) => findNode(state.root, nodeId));

  if (!node) return null;
  if (node.type === "leaf") {
    return <LeafPane node={node} renderView={renderView} />;
  }

  return (
    <SplitPane
      orientation={node.orientation}
      sizes={node.children.map((child) => child.size)}
      onResize={(sizes) => resizeSplit(node.id, sizes)}
    >
      {node.children.map((child) => (
        <PaneRenderer key={child.id} nodeId={child.id} renderView={renderView} />
      ))}
    </SplitPane>
  );
});

const LeafPane = memo(function LeafPane({
  node,
  renderView,
}: {
  node: LeafNode;
  renderView: (ctx: ViewRenderContext) => ReactNode;
}) {
  const { handlePaneBodyDrop } = useTabDnDActions();
  const markTabDirty = useTabsStore((state) => state.markTabDirty);
  const activatePane = useTabsStore((state) => state.activatePane);
  const activateTab = useTabsStore((state) => state.activateTab);
  const closeTab = useTabsStore((state) => state.closeTab);
  // Only this leaf's own tab models & runtimes: select store references
  // separately so `useShallow` compares stable object identities without
  // allocating wrapper objects on every store notification.
  const tabIds = node.tabGroup.tabIds;
  const tabModels = useTabsStore(
    useShallow(
      useCallback(
        (state: { tabs: Record<string, TabModel> }) => {
          const own: Record<string, TabModel> = {};
          for (const id of tabIds) {
            const model = state.tabs[id];
            if (model) own[id] = model;
          }
          return own;
        },
        [tabIds],
      ),
    ),
  );
  const tabRuntimes = useTabsStore(
    useShallow(
      useCallback(
        (state: { tabRuntime: Record<string, TabRuntimeState> }) => {
          const own: Record<string, TabRuntimeState | undefined> = {};
          for (const id of tabIds) {
            own[id] = state.tabRuntime[id];
          }
          return own;
        },
        [tabIds],
      ),
    ),
  );
  const tabs = useMemo(() => {
    const projected: Record<string, TabWithRuntime> = {};
    for (const [id, model] of Object.entries(tabModels)) {
      projected[id] = projectTabModel(model, tabRuntimes[id]);
    }
    return projected;
  }, [tabModels, tabRuntimes]);
  const isStacked = Boolean(node.tabGroup.isStacked);
  const activeTabId = node.tabGroup.activeTabId;
  const activeTab = useProjectedTab(activeTabId);

  // The node prop carries this leaf's own tab group (root is the source of
  // truth in ADR-043), so each pane renders ITS active tab — never another
  // pane's. Rerenders arrive through the tree subscription in the shell and
  // the reactive activeTab subscription for tab state changes (e.g. viewMode).
  const ctx: ViewRenderContext = {
    paneId: node.id,
    activeTabId,
    activeTab,
    markTabDirty,
  };

  return (
    <section
      className="relative flex flex-1 min-h-0 min-w-0 flex-col"
      data-basalt-pane-body=""
      data-pane-id={node.id}
      // Focus anywhere inside a leaf (its tab strip, header, or editor) — or a
      // plain mousedown on blank pane space — focuses that pane, the only way
      // `activePaneId` tracks user intent.
      onFocusCapture={() => activatePane(node.id)}
      onMouseDownCapture={() => activatePane(node.id)}
      // Drop a tab on a pane's body (below the bars, incl. empty panes): the
      // tab moves into THIS pane at the end and focus follows it there.
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("application/x-basalt-tab")) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
        }
      }}
      onDrop={(e) => handlePaneBodyDrop(node.id, e)}
    >
      {isStacked && node.tabGroup.tabIds.length > 0 ? (
        <StackedTabsContainer
          paneId={node.id}
          tabIds={node.tabGroup.tabIds}
          activeTabId={activeTabId}
          tabs={tabs}
          header={renderView({
            paneId: node.id,
            activeTabId,
            activeTab: null,
            markTabDirty,
            isStackedHeaderOnly: true,
          })}
          renderTab={(tab) =>
            renderView({
              paneId: node.id,
              activeTabId,
              activeTab: tab,
              markTabDirty,
              isStackedContent: true,
            })
          }
          onSelectTab={activateTab}
          onCloseTab={(id) => closeTab(id, { force: true })}
        />
      ) : (
        renderView(ctx)
      )}
      <EdgeDropZones paneId={node.id} />
    </section>
  );
});
