import { type ReactNode } from "react";
import type { ViewTabInfo } from "@workspace/views";
import type { LayoutNode, LeafNode, PaneId } from "../types";
import { useTabsStore } from "../store";
import { useTabDnD } from "../hooks/useTabDnD";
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
  node: LayoutNode;
  renderView: (context: ViewRenderContext) => ReactNode;
}

/**
 * Recursive renderer for the split pane layout tree (ADR-025).
 *
 * - LeafNode: renders a tab group via `renderLeaf`
 * - SplitNode: renders a SplitPane with children
 *
 * `useTabDnD` is hoisted here: the drag payload and "is dragging" flag must be
 * shared by every leaf (source pane, drop panes, edge-drop zones), so a single
 * instance arms the whole tree. Drag starts in `TabsBar`, drops elsewhere.
 */
export function PaneRenderer({ node, renderView }: PaneRendererProps) {
  const resizeSplit = useTabsStore((state) => state.resizeSplit);
  const tabDnD = useTabDnD();

  if (node.type === "leaf") {
    return <LeafPane node={node} renderView={renderView} tabDnD={tabDnD} />;
  }

  return (
    <SplitPane
      orientation={node.orientation}
      sizes={node.children.map((child) => child.size)}
      onResize={(sizes) => resizeSplit(node.id, sizes)}
    >
      {node.children.map((child) => (
        <PaneRenderer key={child.id} node={child} renderView={renderView} />
      ))}
    </SplitPane>
  );
}

function LeafPane({
  node,
  renderView,
  tabDnD,
}: {
  node: LeafNode;
  renderView: (ctx: ViewRenderContext) => ReactNode;
  tabDnD: ReturnType<typeof useTabDnD>;
}) {
  const markTabDirty = useTabsStore((state) => state.markTabDirty);
  const activatePane = useTabsStore((state) => state.activatePane);
  const activateTab = useTabsStore((state) => state.activateTab);
  const closeTab = useTabsStore((state) => state.closeTab);
  const tabs = useTabsStore((state) => state.tabs);
  const isStacked = Boolean(node.tabGroup.isStacked);
  const activeTabId = node.tabGroup.activeTabId;
  const activeTab = useTabsStore((state) =>
    activeTabId ? (state.tabs[activeTabId] ?? null) : null,
  );

  // The node prop carries this leaf's own tab group (root is the source of
  // truth in ADR-025), so each pane renders ITS active tab — never another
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
      // Focus anywhere inside a leaf (its tab bar, header, or editor) — or a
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
      onDrop={(e) => tabDnD.handlePaneBodyDrop(node.id, e)}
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
      <EdgeDropZones paneId={node.id} tabDnD={tabDnD} />
    </section>
  );
}
