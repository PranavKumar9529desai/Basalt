import type { IDisposable } from "@workspace/utils";
import type { Workspace, WorkspaceLeaf } from "../../features/workspace";
import { leafTitle } from "./workspaceLeaves";

/**
 * Closed-leaf stack for `tabs:reopen-closed` over the imperative workspace.
 * The `Workspace` has no close event of its own, so `trackClosedLeaves`
 * snapshots every leaf on each workspace change and records leaves that
 * disappear since the previous change.
 */

/** Session-scoped cap: reopening walks back through the most recent closes. */
export const CLOSED_LEAF_LIMIT = 20;

/** Enough of a closed leaf to reopen an independent view of its document. */
export interface ClosedLeafRecord {
  viewType: string;
  state: Record<string, unknown>;
  pinned: boolean;
  title: string;
}

const closedByWorkspace = new WeakMap<Workspace, ClosedLeafRecord[]>();
const trackedWorkspaces = new WeakMap<Workspace, IDisposable>();

function closedRecordOf(leaf: WorkspaceLeaf): ClosedLeafRecord | null {
  if (leaf.viewType === "empty") return null;
  return {
    viewType: leaf.viewType,
    state: { ...leaf.state },
    pinned: leaf.pinned,
    title: leafTitle(leaf),
  };
}

function pushClosedLeaf(workspace: Workspace, record: ClosedLeafRecord): void {
  const stack = closedByWorkspace.get(workspace) ?? [];
  stack.push(record);
  closedByWorkspace.set(workspace, stack.slice(-CLOSED_LEAF_LIMIT));
}

/**
 * Watch a workspace for leaf closes so `tabs:reopen-closed` keeps working on
 * the imperative tree. The last-seen snapshot of every leaf is refreshed on
 * each workspace change; a leaf that disappears since the previous change is
 * recorded as closed (the imperative `Workspace` has no close event of its
 * own). One tracker per workspace: repeat calls return the live tracker, and
 * disposing it unsubscribes and frees the workspace for a later tracker.
 */
export function trackClosedLeaves(workspace: Workspace): IDisposable {
  const existing = trackedWorkspaces.get(workspace);
  if (existing) return existing;
  let seen = new Map<string, ClosedLeafRecord>();
  const refresh = () => {
    const current = new Map<string, ClosedLeafRecord>();
    for (const leaf of workspace.getAllLeaves()) {
      const record = closedRecordOf(leaf);
      if (record) current.set(leaf.id, record);
    }
    for (const [id, record] of seen) {
      if (!current.has(id)) pushClosedLeaf(workspace, record);
    }
    seen = current;
  };
  refresh();
  const unsubscribe = workspace.subscribe(refresh);
  let disposed = false;
  const tracker: IDisposable = {
    dispose: () => {
      if (disposed) return;
      disposed = true;
      unsubscribe();
      if (trackedWorkspaces.get(workspace) === tracker) {
        trackedWorkspaces.delete(workspace);
      }
    },
  };
  trackedWorkspaces.set(workspace, tracker);
  return tracker;
}

/** Whether `reopenClosedLeaf` would reopen anything for this workspace. */
export function hasClosedLeaf(workspace: Workspace): boolean {
  trackClosedLeaves(workspace);
  return (closedByWorkspace.get(workspace)?.length ?? 0) > 0;
}

/** Reopen the most recently closed leaf as a new tab; false when none. */
export function reopenClosedLeaf(workspace: Workspace): boolean {
  trackClosedLeaves(workspace);
  const stack = closedByWorkspace.get(workspace);
  const record = stack?.pop();
  if (!record) return false;
  const leaf = workspace.getLeaf({
    viewType: record.viewType,
    state: { ...record.state },
    newTab: true,
  });
  if (record.pinned) leaf.setPinned(true);
  leaf.setTitle(record.title);
  return true;
}
