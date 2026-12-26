import { RunOnceScheduler, segmentsOf } from "@workspace/utils/pure";
import { decodeTreeColumns } from "./binaryTree";
import { VaultTreeIndex, type LinkKeyRules, type LinkKeyRulesProvider } from "./treeIndex";
import {
  filterVisibleRows,
  VisibleTreeCache,
  type VisibleTreeCacheKey,
} from "./visibleNodes";
import type { FileSortOrder, FlatTreeNode, TreeDecodeResult, VaultTreeColumns } from "../types";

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
  treeVersion: number;
  openFoldersVersion: number;
}

export interface VaultTreeControllerOptions {
  sortOrder?: FileSortOrder;
  onRefresh?: () => void;
  refreshDelayMs?: number;
  linkKeyRules?: LinkKeyRules | LinkKeyRulesProvider | null;
}

function emptySnapshot(
  openFolders: Set<string> = new Set(),
  treeVersion = 0,
  openFoldersVersion = 0,
  rules?: LinkKeyRulesProvider,
): VaultTreeSnapshot {
  return {
    treeNodes: [],
    treeIndex: VaultTreeIndex.empty(treeVersion, rules),
    visibleNodes: [],
    openFolders,
    treeVersion,
    openFoldersVersion,
  };
}

/**
 * Snapshot for columnar trees: exposes `treeNodes` as a lazy getter delegating
 * to `index.toFlatNodes()` so decode, metadata patch, and visibility updates
 * skip eager allocation of a full `FlatTreeNode[]` array.
 */
function columnarSnapshot(
  treeIndex: VaultTreeIndex,
  visibleNodes: FlatTreeNode[],
  openFolders: Set<string>,
  treeVersion: number,
  openFoldersVersion: number,
): VaultTreeSnapshot {
  return {
    get treeNodes(): FlatTreeNode[] {
      return this.treeIndex.toFlatNodes();
    },
    treeIndex,
    visibleNodes,
    openFolders,
    treeVersion,
    openFoldersVersion,
  };
}

/**
 * Pure vault-tree projection/controller logic reused by both the zustand
 * store adapter and boot-safe runtime activation:
 * - columnar tree read model from BTRE bytes or legacy FlatTreeNode[] input
 * - ancestor-stack visibility cached by
 *   `(treeVersion, openFoldersVersion, sortOrder)`
 * - copy-on-write metadata patch publication + trailing refresh scheduling
 * - lifecycle reset/dispose
 */
export class VaultTreeController {
  private state: VaultTreeSnapshot;
  private readonly listeners = new Set<(snapshot: VaultTreeSnapshot) => void>();
  private disposed = false;
  private sortOrder: FileSortOrder;
  private versionCounter = 0;
  private openFoldersRevision = 0;
  private compatTreeNodes: FlatTreeNode[] | null = null;
  private readonly visibleCache = new VisibleTreeCache();
  private readonly scheduler: RunOnceScheduler;
  private readonly onRefresh: () => void;
  private linkKeyRules: LinkKeyRules | null = null;
  private readonly linkKeyRulesProvider: LinkKeyRulesProvider;

  constructor(options: VaultTreeControllerOptions = {}) {
    this.sortOrder = options.sortOrder ?? "name-asc";
    this.onRefresh = options.onRefresh ?? (() => {});
    const initialRules = options.linkKeyRules;
    if (typeof initialRules === "function") this.linkKeyRulesProvider = initialRules;
    else {
      this.linkKeyRules = initialRules ?? null;
      this.linkKeyRulesProvider = () => this.linkKeyRules;
    }
    this.state = emptySnapshot(undefined, 0, 0, this.linkKeyRulesProvider);
    this.scheduler = new RunOnceScheduler(() => {
      if (!this.disposed) this.onRefresh();
    }, options.refreshDelayMs ?? 200);
  }

  getSnapshot(): VaultTreeSnapshot {
    return this.state;
  }

  /** Install the per-vault canonical link rules for indexes created here. */
  setLinkKeyRules(rules: LinkKeyRules | null): void { this.linkKeyRules = rules; }

  get treeVersion(): number {
    return this.state.treeVersion;
  }

  get openFoldersVersion(): number {
    return this.state.openFoldersVersion;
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

  private nextTreeVersion(): number {
    this.versionCounter += 1;
    return this.versionCounter;
  }

  private cacheKey(
    treeVersion: number,
    openFoldersVersion: number,
  ): VisibleTreeCacheKey {
    return {
      treeVersion,
      openFoldersVersion,
      sortOrder: this.sortOrder,
    };
  }

  private selectVisible(
    index: VaultTreeIndex,
    openFolders: ReadonlySet<string>,
    openFoldersVersion: number,
    compatNodes: FlatTreeNode[] | null,
  ): FlatTreeNode[] {
    const key = this.cacheKey(index.version, openFoldersVersion);
    const cached = this.visibleCache.get(key);
    if (cached) return cached.nodes;
    const rows = filterVisibleRows(index.columns, openFolders);
    const nodes = compatNodes
      ? Array.from(rows, (row) => compatNodes[row]!)
      : index.materializeRows(rows);
    this.visibleCache.set({ key, rows, nodes });
    return nodes;
  }

  setSortOrder(sortOrder: FileSortOrder): void {
    this.sortOrder = sortOrder;
  }

  private installLegacyNodes(treeNodes: FlatTreeNode[]): void {
    const version = this.nextTreeVersion();
    const index = VaultTreeIndex.from(treeNodes, version, this.linkKeyRulesProvider);
    const openFolders = this.state.openFolders;
    const rows = filterVisibleRows(index.columns, openFolders);
    const visibleNodes = Array.from(rows, (row) => treeNodes[row]!);
    this.compatTreeNodes = treeNodes;
    this.visibleCache.set({
      key: this.cacheKey(version, this.openFoldersVersion),
      rows,
      nodes: visibleNodes,
    });
    this.publish({
      ...this.state,
      treeNodes,
      treeIndex: index,
      visibleNodes,
      treeVersion: version,
    });
  }

  setTreeNodes(treeNodes: FlatTreeNode[]): void {
    if (this.disposed) return;
    this.installLegacyNodes(treeNodes);
  }

  setSortedTreeNodes(treeNodes: FlatTreeNode[]): void {
    if (this.disposed) return;
    this.installLegacyNodes(treeNodes);
  }

  private makeSnapshot(
    treeIndex: VaultTreeIndex,
    visibleNodes: FlatTreeNode[],
    openFolders: Set<string>,
    treeVersion: number,
    openFoldersVersion: number,
  ): VaultTreeSnapshot {
    if (this.compatTreeNodes !== null) {
      return {
        treeNodes: this.compatTreeNodes,
        treeIndex,
        visibleNodes,
        openFolders,
        treeVersion,
        openFoldersVersion,
      };
    }
    return columnarSnapshot(
      treeIndex,
      visibleNodes,
      openFolders,
      treeVersion,
      openFoldersVersion,
    );
  }

  /** Install directly decoded columnar BTRE bytes as the current tree. */
  setTreeColumns(columns: VaultTreeColumns): void {
    if (this.disposed) return;
    const version = this.nextTreeVersion();
    const index = VaultTreeIndex.fromColumns(columns, version, this.linkKeyRulesProvider);
    const visibleNodes = this.selectVisible(
      index,
      this.state.openFolders,
      this.openFoldersRevision,
      null,
    );
    this.compatTreeNodes = null;
    this.publish(
      columnarSnapshot(
        index,
        visibleNodes,
        this.state.openFolders,
        version,
        this.openFoldersRevision,
      ),
    );
  }

  /** Install an already-built index snapshot without re-encoding columns. */
  setTreeIndex(index: VaultTreeIndex): void {
    if (this.disposed) return;
    this.versionCounter = Math.max(this.versionCounter, index.version);
    const visibleNodes = this.selectVisible(
      index,
      this.state.openFolders,
      this.openFoldersRevision,
      null,
    );
    this.compatTreeNodes = null;
    this.publish(
      columnarSnapshot(
        index,
        visibleNodes,
        this.state.openFolders,
        index.version,
        this.openFoldersRevision,
      ),
    );
  }

  /**
   * Decode BTRE bytes directly into the columnar model. Malformed or
   * truncated bytes return a coded error and leave the previous snapshot
   * (including its tree index) untouched.
   */
  applyTreeBytes(data: unknown): TreeDecodeResult {
    const decoded = decodeTreeColumns(data);
    if (!decoded.ok) return decoded;
    this.setTreeColumns(decoded.value);
    return decoded;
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
    this.openFoldersRevision += 1;
    const visibleNodes = this.selectVisible(
      state.treeIndex,
      next,
      this.openFoldersRevision,
      this.compatTreeNodes,
    );
    this.publish(
      this.makeSnapshot(
        state.treeIndex,
        visibleNodes,
        next,
        state.treeVersion,
        this.openFoldersRevision,
      ),
    );
  }

  toggleFolder(path: string): void {
    if (this.disposed) return;
    const state = this.state;
    const next = new Set(state.openFolders);
    if (next.has(path)) next.delete(path);
    else next.add(path);
    this.openFoldersRevision += 1;
    const visibleNodes = this.selectVisible(
      state.treeIndex,
      next,
      this.openFoldersRevision,
      this.compatTreeNodes,
    );
    this.publish(
      this.makeSnapshot(
        state.treeIndex,
        visibleNodes,
        next,
        state.treeVersion,
        this.openFoldersRevision,
      ),
    );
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
    this.openFoldersRevision += 1;
    const visibleNodes = this.selectVisible(
      state.treeIndex,
      next,
      this.openFoldersRevision,
      this.compatTreeNodes,
    );
    this.publish(
      this.makeSnapshot(
        state.treeIndex,
        visibleNodes,
        next,
        state.treeVersion,
        this.openFoldersRevision,
      ),
    );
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

    const state = this.state;
    const nextIndex = state.treeIndex.patchMetadata(patches);
    if (nextIndex === state.treeIndex) return;
    this.versionCounter = Math.max(this.versionCounter, nextIndex.version);

    if (this.sortOrder.startsWith("mtime-") ||
        this.sortOrder.startsWith("ctime-")) {
      this.scheduler.schedule();
    }

    if (this.compatTreeNodes) {
      // Legacy FlatTreeNode[] input keeps its object/array identity: patch the
      // held nodes in place while the columnar snapshot advances immutably.
      const nodes = this.compatTreeNodes;
      for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i]!;
        const mtime = patches.get(node.path);
        if (mtime === undefined || node.mtime === mtime) continue;
        node.mtime = mtime;
      }
      this.visibleCache.rekey(
        this.cacheKey(nextIndex.version, this.openFoldersVersion),
      );
      this.publish({
        ...state,
        treeIndex: nextIndex,
        treeVersion: nextIndex.version,
      });
      return;
    }

    const visibleNodes = this.selectVisible(
      nextIndex,
      state.openFolders,
      this.openFoldersRevision,
      null,
    );
    this.publish(
      columnarSnapshot(
        nextIndex,
        visibleNodes,
        state.openFolders,
        nextIndex.version,
        this.openFoldersRevision,
      ),
    );
  }

  /** Clear the projection while preserving open folders. */
  reset(): void {
    if (this.disposed) return;
    this.scheduler.cancel();
    this.visibleCache.clear();
    this.compatTreeNodes = null;
    const version = this.nextTreeVersion();
    this.publish({
      treeNodes: [],
      treeIndex: VaultTreeIndex.empty(version, this.linkKeyRulesProvider),
      visibleNodes: [],
      openFolders: this.state.openFolders,
      treeVersion: version,
      openFoldersVersion: this.openFoldersRevision,
    });
  }

  resetTree(): void {
    if (this.disposed) return;
    this.scheduler.cancel();
    this.visibleCache.clear();
    this.compatTreeNodes = null;
    const version = this.nextTreeVersion();
    this.openFoldersRevision += 1;
    this.publish(emptySnapshot(new Set(), version, this.openFoldersRevision, this.linkKeyRulesProvider));
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.scheduler.cancel();
    this.listeners.clear();
    this.visibleCache.clear();
    this.compatTreeNodes = null;
    this.state = emptySnapshot();
  }
}

export function createVaultTreeController(
  options?: VaultTreeControllerOptions,
): VaultTreeController {
  return new VaultTreeController(options);
}
