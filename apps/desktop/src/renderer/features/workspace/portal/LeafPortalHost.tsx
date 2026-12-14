import {
  Fragment,
  Suspense,
  createElement,
  memo,
  useCallback,
  useMemo,
  useSyncExternalStore,
  type ComponentType,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import type { Workspace } from "../core/Workspace";
import type { WorkspaceLeaf } from "../core/WorkspaceLeaf";

/** Structural subset of the App hub this host needs (ADR-0139 §2.6). */
export interface LeafPortalAppLike {
  views: {
    get(type: string): {
      component?: unknown;
      title?: string;
      name?: string;
      canRename?: boolean;
      canToggleMode?: boolean;
    } | undefined;
  };
}

export interface LeafViewProps {
  leaf: WorkspaceLeaf;
  app: LeafPortalAppLike;
}

export interface LeafPortalHostProps {
  workspace: Workspace;
  app: LeafPortalAppLike;
  renderLeaf?: (leaf: WorkspaceLeaf) => ReactNode;
  renderLeafHeader?: (leaf: WorkspaceLeaf, headerKey: string) => ReactNode;
}

type LeafComponent = ComponentType<LeafViewProps>;

function resolveLeafComponent(
  app: LeafPortalAppLike,
  leaf: WorkspaceLeaf,
): LeafComponent | null {
  const component = app.views.get(leaf.viewType)?.component;
  if (typeof component === "function") return component as LeafComponent;
  if (component && typeof component === "object") {
    return component as LeafComponent;
  }
  return null;
}

interface LeafPortalContentProps {
  leaf: WorkspaceLeaf;
  app: LeafPortalAppLike;
  renderLeaf?: (leaf: WorkspaceLeaf) => ReactNode;
  contentKey: string;
}

function leafContentKey(leaf: WorkspaceLeaf): string {
  let stateJson = "";
  try {
    stateJson = JSON.stringify(leaf.state);
  } catch {
    stateJson = "";
  }
  return `${leaf.viewType}|${leaf.getTitle()}|${leaf.pinned}|${leaf.history.index}|${stateJson}`;
}

function shouldRenderLeafHeader(leaf: WorkspaceLeaf): boolean {
  if (leaf.isInSidedock()) return false;
  if (leaf.viewType === "empty") return false;
  const path = typeof leaf.state.path === "string" ? leaf.state.path : "";
  return !path.startsWith("folder://");
}

function leafHeaderKey(leaf: WorkspaceLeaf, workspace: Workspace): string {
  const multiplePanes =
    workspace.rootSplit.children.length > 1 ||
    workspace.rootSplit.children.some((child) => child.kind === "split");
  return `${leafContentKey(leaf)}|${workspace.activeLeaf === leaf}|${multiplePanes}`;
}

const LeafHeaderSlot = memo(
  function LeafHeaderSlot({
    leaf,
    renderLeafHeader,
    headerKey,
  }: {
    leaf: WorkspaceLeaf;
    renderLeafHeader: (leaf: WorkspaceLeaf, headerKey: string) => ReactNode;
    headerKey: string;
  }) {
    return <>{renderLeafHeader(leaf, headerKey)}</>;
  },
  (previous, next) =>
    previous.leaf === next.leaf &&
    previous.renderLeafHeader === next.renderLeafHeader &&
    previous.headerKey === next.headerKey,
);

const LeafPortalContent = memo(
  function LeafPortalContent({
    leaf,
    app,
    renderLeaf,
    contentKey,
  }: LeafPortalContentProps) {
    const content = renderLeaf ? (
      renderLeaf(leaf)
    ) : (
      <LeafViewFromRegistry app={app} leaf={leaf} contentKey={contentKey} />
    );
    return (
      <Suspense
        fallback={
          <div className="workspace-view-loading sat-type-compact">
            Loading…
          </div>
        }
      >
        {content}
      </Suspense>
    );
  },
  (previous, next) =>
    previous.leaf === next.leaf &&
    previous.app === next.app &&
    previous.renderLeaf === next.renderLeaf &&
    previous.contentKey === next.contentKey,
);

function LeafViewFromRegistry({
  app,
  leaf,
  contentKey,
}: LeafViewProps & { contentKey: string }) {
  const Component = resolveLeafComponent(app, leaf);
  if (!Component) {
    return (
      <div className="workspace-view-unavailable sat-type-compact">
        View unavailable: {leaf.viewType}
      </div>
    );
  }
  return createElement(
    Component as ComponentType<LeafViewProps & { stateKey?: string }>,
    { leaf, app, stateKey: contentKey },
  );
}

/**
 * The single React tree for every leaf view. Each mounted leaf is portalled
 * into its stable `contentEl` keyed by `leaf.id`; moving a leaf between
 * panes re-parents DOM imperatively, so React keeps the view mounted.
 */
export function LeafPortalHost({
  workspace,
  app,
  renderLeaf,
  renderLeafHeader,
}: LeafPortalHostProps) {
  const subscribe = useCallback(
    (onStoreChange: () => void) => workspace.subscribe(onStoreChange),
    [workspace],
  );
  const getVersion = useCallback(
    () => workspace.getChangeVersion(),
    [workspace],
  );
  const version = useSyncExternalStore(subscribe, getVersion, getVersion);

  // Depend on `version` directly so React Compiler does not memoize
  // `getMountedLeaves()` and the portal list across workspace mutations.
  const leaves = useMemo(
    () => (version >= 0 ? workspace.getMountedLeaves() : []),
    [workspace, version],
  );
  return (
    <>
      {leaves.map((leaf) => {
        const contentPortal = createPortal(
          <LeafPortalContent
            key={leaf.id}
            leaf={leaf}
            app={app}
            renderLeaf={renderLeaf}
            contentKey={leafContentKey(leaf)}
          />,
          leaf.contentEl,
          leaf.id,
        );
        if (!renderLeafHeader || !shouldRenderLeafHeader(leaf)) {
          return contentPortal;
        }
        return (
          <Fragment key={leaf.id}>
            {contentPortal}
            {createPortal(
              <LeafHeaderSlot
                key={`${leaf.id}:header`}
                leaf={leaf}
                renderLeafHeader={renderLeafHeader}
                headerKey={leafHeaderKey(leaf, workspace)}
              />,
              leaf.viewHeaderEl,
              `${leaf.id}:header`,
            )}
          </Fragment>
        );
      })}
    </>
  );
}
