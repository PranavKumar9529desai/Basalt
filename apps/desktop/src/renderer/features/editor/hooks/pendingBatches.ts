import type { FileChangeBatch } from "@workspace/views";

/** Coalesce external batches deferred while a leaf is inactive. */
export function mergePendingBatches(
  prev: FileChangeBatch | null,
  next: FileChangeBatch,
): FileChangeBatch {
  if (!prev) return next;
  const changesByPath = new Map(prev.changes.map((c) => [c.path, c]));
  for (const change of next.changes) changesByPath.set(change.path, change);
  return {
    paths: new Set([...prev.paths, ...next.paths]),
    changes: [...changesByPath.values()],
    needsTreeRefresh: prev.needsTreeRefresh || next.needsTreeRefresh,
    truncated: prev.truncated || next.truncated,
  };
}
