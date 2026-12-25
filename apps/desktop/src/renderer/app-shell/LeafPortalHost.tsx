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
import type {
  Workspace,
  WorkspaceLeaf,
} from "../features/workspace";
import { WorkspaceTabs } from "../features/workspace";
import type { App } from "../shared/app";

/** Structural subset of the App hub this host needs (ADR-0139 §2.6). */
export interface LeafPortalAppLike {
  views: {
    get(type: string): {
      component?: unknown;
      createView?: unknown;
      title?: string;
      name?: string;
      canRename?: boolean;
      canToggleMode?: boolean;
    } | undefined;
    subscribe?: (listener: () => void) => () => void;
  };
  events?: App["events"];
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

function subscribeToLeaf(
  leaf: WorkspaceLeaf,
  onStoreChange: () => void,
): () => void {
  const subscription = leaf.onDidChangeState(onStoreChange);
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
    "use no memo";
    const content = renderLeaf ? (
      renderLeaf(leaf)
    ) : (
      <LeafViewFromRegistry app={app} leaf={leaf} viewType={leaf.viewType} />
    );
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
  leaf: WorkspaceLeaf;
  contentKey: string;
  app: LeafPortalAppLike;
  renderLeafHeader: (leaf: WorkspaceLeaf, headerKey: string) => ReactNode;
}

function LeafHeaderPortal({
  leaf,
  contentKey,
  app,
  renderLeafHeader,
}: LeafHeaderPortalProps) {
  "use no memo";
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      const events = app.events;
      if (!events) return () => {};
      const offLayout = events.on("workspace:layout-changed", onStoreChange);
      const offLeaves = events.on("workspace:leaves-changed", onStoreChange);
      return () => {
        offLayout();
        offLeaves();
      };
    },
    [app.events],
  );
  const shown = useSyncExternalStore(
    subscribe,
    () => shouldRenderLeafHeader(leaf),
    () => false,
  );
  const headerKey = shown ? contentKey : "";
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

interface LeafPortalEntryProps {
  leaf: WorkspaceLeaf;
  app: LeafPortalAppLike;
  renderLeaf?: (leaf: WorkspaceLeaf) => ReactNode;
  renderLeafHeader?: (leaf: WorkspaceLeaf, headerKey: string) => ReactNode;
}

const LeafPortalEntry = memo(function LeafPortalEntry({
  leaf,
  app,
  renderLeaf,
  renderLeafHeader,
}: LeafPortalEntryProps) {
  "use no memo";
  const stateVersion = useLeafStateVersion(leaf);
  const subscribeViews = useCallback(
    (onStoreChange: () => void) => app.views.subscribe?.(onStoreChange) ?? (() => {}),
    [app.views],
  );
  const isNative = useSyncExternalStore(
    subscribeViews,
    () => typeof app.views.get(leaf.viewType)?.createView === "function",
    () => false,
  );
  const contentKey = `${leaf.viewType}|${stateVersion}`;
  // Native `BasaltView` descriptors are mounted exclusively by `ViewHost`.
  const contentPortal = isNative
    ? null
    : createPortal(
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
      leaf={leaf}
      contentKey={contentKey}
      app={app}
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
 * The single React tree for every mounted leaf view. Each leaf is portalled
 * into its stable `contentEl` keyed by `leaf.id`; moving a leaf between panes
 * reparents DOM imperatively, so React keeps the view mounted.
 */
export function LeafPortalHost({
  workspace,
  app,
  renderLeaf,
  renderLeafHeader,
}: LeafPortalHostProps) {
  const versionRef = useRef(0);
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      const events = app.events;
      if (!events) return () => {};
      return events.on("workspace:leaves-changed", () => {
        versionRef.current += 1;
        onStoreChange();
      });
    },
    [app.events],
  );
  const version = useSyncExternalStore(
    subscribe,
    () => versionRef.current,
    () => 0,
  );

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
          leaf={leaf}
          app={app}
          renderLeaf={renderLeaf}
          renderLeafHeader={renderLeafHeader}
        />
      ))}
    </>
  );
}
