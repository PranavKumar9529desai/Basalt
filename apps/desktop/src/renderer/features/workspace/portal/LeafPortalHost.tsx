import {
  Fragment,
  Suspense,
  createElement,
  memo,
  useCallback,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ComponentType,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import type { Workspace } from "../core/Workspace";
import type { WorkspaceLeaf } from "../core/WorkspaceLeaf";
import { WorkspaceTabs } from "../core/WorkspaceTabs";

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
  /** Id of the leaf hosting this view (`leaf.id`). */
  leafId: string;
  /** Id of the hosting pane container (`WorkspaceTabs` id, glossary-correct pane). */
  paneId: string;
  /** The hosting pane container, or null when the leaf's parent is not a pane. */
  pane: WorkspaceTabs | null;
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

function shouldRenderLeafHeader(leaf: WorkspaceLeaf): boolean {
  if (leaf.isInSidedock()) return false;
  if (leaf.viewType === "empty") return false;
  const path = typeof leaf.state.path === "string" ? leaf.state.path : "";
  return !path.startsWith("folder://");
}

function hasMultipleRootPanes(workspace: Workspace): boolean {
  return (
    workspace.rootSplit.children.length > 1 ||
    workspace.rootSplit.children.some((child) => child.kind === "split")
  );
}

function subscribeToLeaf(
  leaf: WorkspaceLeaf,
  onStoreChange: () => void,
): () => void {
  const subscription = leaf.onDidChange(onStoreChange);
  return () => subscription.dispose();
}

function useLeafStateVersion(leaf: WorkspaceLeaf): number {
  "use no memo";
  const subscribe = useCallback(
    (onStoreChange: () => void) => subscribeToLeaf(leaf, onStoreChange),
    [leaf],
  );
  const getSnapshot = useCallback(() => leaf.stateVersion, [leaf]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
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
    // `leaf` is a stable object whose state mutates in place, so compiler
    // memoization would cache the content element on leaf identity and skip
    // the subtree when a tab is repointed. The outer memo comparator already
    // keys on `contentKey`.
    "use no memo";
    const content = renderLeaf ? (
      renderLeaf(leaf)
    ) : (
      <LeafViewFromRegistry app={app} leaf={leaf} viewType={leaf.viewType} />
    );
    // The pane-body DOM contract (formerly the legacy leaf wrapper's): a
    // flex column filling the leaf around a relative pane-body div, so
    // fragment-rooted views size correctly. `data-state-key` carries
    // `contentKey` (view type + state version) so React tracks
    // `leaf.stateVersion` changes here and re-renders the projection.
    return (
      <div className="flex h-full min-h-0 flex-col" data-state-key={contentKey}>
        <div
          className="relative flex min-h-0 flex-1 flex-col"
          data-basalt-pane-body=""
          data-pane-id={leaf.parent?.id ?? ""}
        >
          <Suspense
            fallback={
              <div className="workspace-view-loading sat-type-compact">
                Loading…
              </div>
            }
          >
            {content}
          </Suspense>
        </div>
      </div>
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
}: Pick<LeafViewProps, "app" | "leaf"> & { viewType: string }) {
  "use no memo";
  const Component = resolveLeafComponent(app, leaf);
  if (!Component) {
    return (
      <div className="workspace-view-unavailable sat-type-compact">
        View unavailable: {leaf.viewType}
      </div>
    );
  }
  return createElement(Component as ComponentType<LeafViewProps>, {
    leaf,
    app,
    leafId: leaf.id,
    paneId: leaf.parent?.id ?? "",
    pane: leaf.parent instanceof WorkspaceTabs ? leaf.parent : null,
  });
}

interface LeafHeaderPortalProps {
  workspace: Workspace;
  leaf: WorkspaceLeaf;
  contentKey: string;
  renderLeafHeader: (leaf: WorkspaceLeaf, headerKey: string) => ReactNode;
}

function LeafHeaderPortal({
  workspace,
  leaf,
  contentKey,
  renderLeafHeader,
}: LeafHeaderPortalProps) {
  "use no memo";
  const subscribe = useCallback(
    (onStoreChange: () => void) => workspace.subscribe(onStoreChange),
    [workspace],
  );
  const getHeaderKey = useCallback(() => {
    if (!shouldRenderLeafHeader(leaf)) return "";
    return `${contentKey}|${workspace.activeLeaf === leaf}|${hasMultipleRootPanes(workspace)}`;
  }, [contentKey, leaf, workspace]);
  const headerKey = useSyncExternalStore(subscribe, getHeaderKey, getHeaderKey);
  if (!headerKey) return null;
  return createPortal(
    <LeafHeaderSlot
      key={`${leaf.id}:header`}
      leaf={leaf}
      renderLeafHeader={renderLeafHeader}
      headerKey={headerKey}
    />,
    leaf.viewHeaderEl,
    `${leaf.id}:header`,
  );
}

interface LeafPortalEntryProps extends LeafPortalHostProps {
  leaf: WorkspaceLeaf;
}

const LeafPortalEntry = memo(function LeafPortalEntry({
  workspace,
  leaf,
  app,
  renderLeaf,
  renderLeafHeader,
}: LeafPortalEntryProps) {
  "use no memo";
  const stateVersion = useLeafStateVersion(leaf);
  const contentKey = `${leaf.viewType}|${stateVersion}`;
  const contentPortal = createPortal(
    <LeafPortalContent
      key={leaf.id}
      leaf={leaf}
      app={app}
      renderLeaf={renderLeaf}
      contentKey={contentKey}
    />,
    leaf.contentEl,
    leaf.id,
  );
  const headerPortal = renderLeafHeader ? (
    <LeafHeaderPortal
      workspace={workspace}
      leaf={leaf}
      contentKey={contentKey}
      renderLeafHeader={renderLeafHeader}
    />
  ) : null;
  return (
    <Fragment key={leaf.id}>
      {contentPortal}
      {headerPortal}
    </Fragment>
  );
});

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
    () => workspace.getMountedLeavesVersion(),
    [workspace],
  );
  const version = useSyncExternalStore(subscribe, getVersion, getVersion);

  // Depend on `version` directly so React Compiler does not memoize
  // `getMountedLeaves()` and the portal list across workspace mutations.
  // Keep surviving leaves in their prior relative order so moving a leaf
  // between panes or docks avoids reordering React's portal array (which
  // triggers Placement / StrictMode effect re-invocation).
  const orderedRef = useRef<WorkspaceLeaf[]>([]);
  const leaves = useMemo(() => {
    if (version < 0) return [];
    const mounted = workspace.getMountedLeaves();
    const mountedSet = new Set(mounted);
    const next = orderedRef.current.filter((leaf) => mountedSet.has(leaf));
    const seen = new Set(next);
    for (const leaf of mounted) {
      if (!seen.has(leaf)) {
        seen.add(leaf);
        next.push(leaf);
      }
    }
    orderedRef.current = next;
    return next;
  }, [workspace, version]);
  return (
    <>
      {leaves.map((leaf) => (
        <LeafPortalEntry
          key={leaf.id}
          workspace={workspace}
          leaf={leaf}
          app={app}
          renderLeaf={renderLeaf}
          renderLeafHeader={renderLeafHeader}
        />
      ))}
    </>
  );
}
