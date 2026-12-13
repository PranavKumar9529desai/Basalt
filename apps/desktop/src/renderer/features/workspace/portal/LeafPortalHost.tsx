import {
  Suspense,
  createElement,
  useCallback,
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
    get(type: string): { component?: unknown; title?: string } | undefined;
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

function LeafViewFromRegistry({
  app,
  leaf,
}: LeafViewProps) {
  const Component = resolveLeafComponent(app, leaf);
  if (!Component) {
    return (
      <div className="workspace-view-unavailable sat-type-compact">
        View unavailable: {leaf.viewType}
      </div>
    );
  }
  return createElement(Component, { leaf, app });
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
}: LeafPortalHostProps) {
  const subscribe = useCallback(
    (onStoreChange: () => void) => workspace.subscribe(onStoreChange),
    [workspace],
  );
  const getVersion = useCallback(
    () => workspace.getChangeVersion(),
    [workspace],
  );
  useSyncExternalStore(subscribe, getVersion, getVersion);

  const leaves = workspace.getMountedLeaves();
  return (
    <>
      {leaves.map((leaf) => {
        const content = renderLeaf ? (
          renderLeaf(leaf)
        ) : (
          <LeafViewFromRegistry app={app} leaf={leaf} />
        );
        return createPortal(
          <Suspense
            key={leaf.id}
            fallback={
              <div className="workspace-view-loading sat-type-compact">
                Loading…
              </div>
            }
          >
            {content}
          </Suspense>,
          leaf.contentEl,
          leaf.id,
        );
      })}
    </>
  );
}
