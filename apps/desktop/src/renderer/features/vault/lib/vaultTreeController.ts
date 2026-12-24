import { RunOnceScheduler, segmentsOf } from "@workspace/utils/pure";
import { VaultTreeIndex } from "./treeIndex";
import { filterVisibleTreeNodes } from "./visibleNodes";
import type { FileSortOrder, FlatTreeNode } from "../types";

/**
 * The batch fields the tree reads. Structurally compatible with the shared
 * `VaultChangeBatchView`; declared here because features may not import
 * `shared/` (basalt/no-upward-layer-imports).
 */
export interface VaultTreeChangeBatch {
  changes: readonly {
    path: string;
    kind: "created" | "modified" | "metadata" | "removed";
    /** Present for `metadata` changes (and only those are patched). */
    mtime?: number | null;
  }[];
  truncated: boolean;
  needsTreeRefresh: boolean;
}

export interface VaultTreeSnapshot {
  treeNodes: FlatTreeNode[];
  treeIndex: VaultTreeIndex;
  visibleNodes: FlatTreeNode[];
  openFolders: Set<string>;
}

export interface VaultTreeControllerOptions {
  sortOrder?: FileSortOrder;
  onRefresh?: () => void;
  refreshDelayMs?: number;
}

function emptySnapshot(openFolders: Set<string> = new Set()): VaultTreeSnapshot {
  return {
    treeNodes: [],
    treeIndex: VaultTreeIndex.empty(),
    visibleNodes: [],
    openFolders,
  };
}

/**
 * Pure vault-tree projection/controller logic reused by both the zustand
 * store adapter and boot-safe runtime activation:
 * - tree projection (`treeNodes` -> `treeIndex` -> `visibleNodes`)
 * - folder open/toggle semantics with no-op identity preservation
 * - batch metadata in-place mtime patching + trailing refresh scheduling
 * - lifecycle reset/dispose
 */
export class VaultTreeController {
  private state: VaultTreeSnapshot = emptySnapshot();
  private readonly listeners = new Set<(snapshot: VaultTreeSnapshot) => void>();
  private disposed = false;
  private sortOrder: FileSortOrder;
  private readonly scheduler: RunOnceScheduler;
  private readonly onRefresh: () => void;

  constructor(options: VaultTreeControllerOptions = {}) {
    this.sortOrder = options.sortOrder ?? "name-asc";
    this.onRefresh = options.onRefresh ?? (() => {});
    this.scheduler = new RunOnceScheduler(() => {
      if (!this.disposed) this.onRefresh();
    }, options.refreshDelayMs ?? 200);
  }

  getSnapshot(): VaultTreeSnapshot {
    return this.state;
  }

  subscribe(listener: (snapshot: VaultTreeSnapshot) => void): () => void {
    if (this.disposed) return () => {};
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private publish(next: VaultTreeSnapshot): void {
    if (this.disposed || next === this.state) return;
    this.state = next;
    for (const listener of this.listeners) listener(this.state);
  }

  setSortOrder(sortOrder: FileSortOrder): void {
    this.sortOrder = sortOrder;
  }

  setTreeNodes(treeNodes: FlatTreeNode[]): void {
    if (this.disposed) return;
    const state = this.state;
    this.publish({
      ...state,
      treeNodes,
      treeIndex: VaultTreeIndex.from(treeNodes),
      visibleNodes: filterVisibleTreeNodes(treeNodes, state.openFolders),
    });
  }

  setSortedTreeNodes(treeNodes: FlatTreeNode[]): void {
    if (this.disposed) return;
    const state = this.state;
    this.publish({
      ...state,
      treeNodes,
      visibleNodes: filterVisibleTreeNodes(treeNodes, state.openFolders),
    });
  }

  setOpenFolders(folders: string[] | Set<string>): void {
    if (this.disposed) return;
    const state = this.state;
    const next = folders instanceof Set ? folders : new Set<string>(folders);
    const current = state.openFolders;
    if (
      next.size === current.size &&
      [...next].every((folder) => current.has(folder))
    ) {
      return;
    }
    this.publish({
      ...state,
      openFolders: next,
      visibleNodes: filterVisibleTreeNodes(state.treeNodes, next),
    });
  }

  toggleFolder(path: string): void {
    if (this.disposed) return;
    const state = this.state;
    const next = new Set(state.openFolders);
    if (next.has(path)) next.delete(path);
    else next.add(path);
    this.publish({
      ...state,
      openFolders: next,
      visibleNodes: filterVisibleTreeNodes(state.treeNodes, next),
    });
  }

  openFolder(path: string): void {
    if (this.disposed || !path) return;
    const state = this.state;
    const parts = segmentsOf(path);
    let next: Set<string> | null = null;
    let acc = "";
    for (const part of parts) {
      acc = acc ? `${acc}/${part}` : part;
      // Check the pending set once it exists, so a path whose ancestors are
      // all open allocates nothing — revealing the active note runs on every
      // navigation and a rewrite would wake every tree subscriber.
      if ((next ?? state.openFolders).has(acc)) continue;
      next ??= new Set(state.openFolders);
      next.add(acc);
    }
    if (!next) return;
    this.publish({
      ...state,
      openFolders: next,
      visibleNodes: filterVisibleTreeNodes(state.treeNodes, next),
    });
  }

  applyVaultChanges(batch: VaultTreeChangeBatch): void {
    if (this.disposed) return;
    if (batch.truncated || batch.needsTreeRefresh) {
      // A full scan supersedes any metadata patch in the same batch.
      this.scheduler.schedule();
      return;
    }
    if (batch.changes.length === 0) return;

    // Collect metadata patches first, then touch nodes in one pass: a save
    // batch carries a handful of paths, but the tree carries every node.
    let patches: Map<string, number> | null = null;
    for (const change of batch.changes) {
      if (change.kind !== "metadata" || change.mtime == null) continue;
      patches ??= new Map();
      patches.set(change.path, Number(change.mtime));
    }
    if (!patches) return;

    // Patch the held node objects in place. visibleNodes entries reference
    // these same objects, so the batch lands on the projection with the
    // visible array identity intact — no filterVisibleTreeNodes rebuild.
    const nodes = this.state.treeNodes;
    let touched = false;
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i]!;
      const mtime = patches.get(node.path);
      if (mtime === undefined || node.mtime === mtime) continue;
      node.mtime = mtime;
      touched = true;
    }
    if (!touched) return;
    if (
      this.sortOrder.startsWith("mtime-") ||
      this.sortOrder.startsWith("ctime-")
    ) {
      this.scheduler.schedule();
    }
  }

  /** Clear the projection while preserving open folders. */
  reset(): void {
    if (this.disposed) return;
    this.scheduler.cancel();
    const state = this.state;
    this.publish({
      ...state,
      treeNodes: [],
      treeIndex: VaultTreeIndex.empty(),
      visibleNodes: [],
    });
  }

  resetTree(): void {
    if (this.disposed) return;
    this.scheduler.cancel();
    this.publish(emptySnapshot());
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.scheduler.cancel();
    this.listeners.clear();
    this.state = emptySnapshot();
  }
}

export function createVaultTreeController(
  options?: VaultTreeControllerOptions,
): VaultTreeController {
  return new VaultTreeController(options);
}
