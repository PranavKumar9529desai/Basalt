import type { IDisposable } from "@workspace/utils/pure";
import type { Workspace, WorkspaceLeaf } from "../../features/workspace";
import type { App } from "../app";
import { getAppRuntime } from "./appRuntimeRef";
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

export interface ClosedLeavesTracker {
  /** Watch a workspace; idempotent per workspace, disposal unsubscribes. */
  track(
    workspace: Workspace,
    events?: App["events"],
  ): IDisposable;
  /** Whether `reopen` would reopen anything for this workspace. */
  has(workspace: Workspace): boolean;
  /** Reopen the most recently closed leaf as a new tab; false when none. */
  reopen(workspace: Workspace): boolean;
  dispose(): void;
}

function closedRecordOf(leaf: WorkspaceLeaf): ClosedLeafRecord | null {
  if (leaf.viewType === "empty") return null;
  return {
    viewType: leaf.viewType,
    state: { ...leaf.state },
    pinned: leaf.pinned,
    title: leafTitle(leaf),
  };
}

/**
 * Vault-lifetime closed-leaf stack: owns the per-workspace history and its
 * live change subscription. Constructed by `VaultPresentation`; no module
 * state survives outside the vault runtime.
 */
export function createClosedLeavesTracker(): ClosedLeavesTracker {
  const closedByWorkspace = new Map<Workspace, ClosedLeafRecord[]>();
  const trackedWorkspaces = new Map<Workspace, IDisposable>();

  function pushClosedLeaf(workspace: Workspace, record: ClosedLeafRecord): void {
    const stack = closedByWorkspace.get(workspace) ?? [];
    stack.push(record);
    closedByWorkspace.set(workspace, stack.slice(-CLOSED_LEAF_LIMIT));
  }

  function track(
    workspace: Workspace,
    events: App["events"] | undefined = getAppRuntime()?.app?.events,
  ): IDisposable {
    const existing = trackedWorkspaces.get(workspace);
    if (existing) return existing;
    if (!events) return { dispose: () => {} };
    let seen = new Map<string, ClosedLeafRecord>();
    const subscriptions = new Map<string, { dispose(): void }>();
    const refresh = () => {
      const current = new Map<string, ClosedLeafRecord>();
      const liveIds = new Set<string>();
      for (const leaf of workspace.getAllLeaves()) {
        liveIds.add(leaf.id);
        const record = closedRecordOf(leaf);
        if (record) current.set(leaf.id, record);
        if (!subscriptions.has(leaf.id)) {
          subscriptions.set(
            leaf.id,
            leaf.onDidChangeState(() => {
              const updated = closedRecordOf(leaf);
              if (updated) seen.set(leaf.id, updated);
              else seen.delete(leaf.id);
            }),
          );
        }
      }
      for (const [id, record] of seen) {
        if (!liveIds.has(id)) pushClosedLeaf(workspace, record);
      }
      for (const [id, subscription] of Array.from(subscriptions)) {
        if (liveIds.has(id)) continue;
        subscription.dispose();
        subscriptions.delete(id);
      }
      seen = current;
    };
    refresh();
    const offTabs = events.on("workspace:tabs-changed", refresh);
    const offLeaves = events.on("workspace:leaves-changed", refresh);
    let disposed = false;
    const tracker: IDisposable = {
      dispose: () => {
        if (disposed) return;
        disposed = true;
        offTabs();
        offLeaves();
        for (const subscription of subscriptions.values()) subscription.dispose();
        subscriptions.clear();
        if (trackedWorkspaces.get(workspace) === tracker) {
          trackedWorkspaces.delete(workspace);
        }
      },
    };
    trackedWorkspaces.set(workspace, tracker);
    return tracker;
  }

  function ensureTracked(workspace: Workspace): void {
    if (!trackedWorkspaces.has(workspace)) track(workspace);
  }

  return {
    track,
    has(workspace): boolean {
      ensureTracked(workspace);
      return (closedByWorkspace.get(workspace)?.length ?? 0) > 0;
    },
    reopen(workspace): boolean {
      ensureTracked(workspace);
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
    },
    dispose(): void {
      for (const tracker of trackedWorkspaces.values()) tracker.dispose();
      trackedWorkspaces.clear();
      closedByWorkspace.clear();
    },
  };
}
