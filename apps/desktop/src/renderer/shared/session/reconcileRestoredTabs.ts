import { getAppRuntime } from "../actions/appRuntimeRef";
import { pruneLeavesMissingFromTree } from "../actions/workspaceLeaves";
import type { FlatTreeNode } from "../../features/vault";

/**
 * Drop restored leaves that name a note the vault no longer has.
 *
 * Boot hydrates the layout from the persisted snapshot before the file
 * tree exists (the tree is a deferred promise so the shell paints first), so a
 * note deleted — or moved — while the app was closed survives in the snapshot.
 * Opening it fails at the RPC layer: `open_note` cannot resolve the path, which
 * surfaces as `failed to resolve path: entity not found` on every later boot
 * and leaves an editor leaf bound to nothing.
 *
 * The tree seed is the first authoritative file list of the session, and it is
 * already in hand here, so the reconciliation costs no extra IPC. When the
 * runtime is already registered it prunes immediately; otherwise the
 * hydration path in `appRuntime` prunes against the seeded tree store.
 *
 * One-shot by design: called on the boot seed only, never on a live tree
 * refresh. A refresh reports external deletions of *open* documents, and the
 * editor owns that case (it keeps the buffer and lets the user decide).
 */
export function reconcileRestoredTabs(tree: readonly FlatTreeNode[]): void {
  if (tree.length === 0) return;
  const workspace = getAppRuntime()?.workspace;
  if (!workspace) return;
  const validPaths = new Set(
    tree.map((n) => (n.kind === "folder" ? `folder://${n.path}` : n.path)),
  );
  validPaths.add("folder://");
  pruneLeavesMissingFromTree(workspace, validPaths);
}
