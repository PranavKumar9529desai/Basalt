/**
 * Pure imperative state and action controller for the native File Explorer
 * view (ADR-0149 / ADR-0151). Owns `openFolders`, selection, cut clipboard,
 * inline ghost/rename state, and context-menu state with zero React and zero
 * Zustand store mirroring.
 */
import {
  dirname,
  folderUriFor,
  leafModeForEvent,
  type LeafMode,
} from "@workspace/utils/pure";
import {
  createEmptyTreeIndex,
  filterVisibleRows,
  parentContextFor,
} from "../../features/vault/runtime";
import type { FileSortOrder, FlatTreeNode } from "../../features/vault/types";
import {
  formatExplorerCopyText,
  runCommitGhostEdit,
  runCommitRename,
  runCreateUntitledNote,
  runPastePaths,
  writeExplorerClipboard,
} from "./FileExplorerActions";
import type { ExplorerCopyAsFormat } from "./FileExplorerContextMenu";
import type {
  CutItem,
  ExplorerMenuTarget,
  ExplorerTreeIndex,
  FileExplorerControllerOptions,
  FileExplorerSnapshot,
} from "./FileExplorerControllerTypes";
import {
  addOpenFolderAncestors,
  canPasteCutItems,
  computeNextSelection,
  sameStringSet,
} from "./FileExplorerSelection";
import type { TreeGhostNode } from "./FileExplorerTree";

export type {
  CutItem,
  ExplorerMenuTarget,
  ExplorerTreeIndex,
  FileExplorerControllerOptions,
  FileExplorerSnapshot,
};

const GHOST_ID = "__ghost__";

export class FileExplorerController {
  private readonly options: FileExplorerControllerOptions;
  private readonly listeners = new Set<(snapshot: FileExplorerSnapshot) => void>();
  private treeIndex: ExplorerTreeIndex = createEmptyTreeIndex();
  private openFolders: Set<string>;
  private selectedIds = new Set<string>();
  private anchorId: string | null = null;
  private focusedId: string | null = null;
  private focusedNode: FlatTreeNode | null = null;
  private cutItems: CutItem[] = [];
  private cutIds = new Set<string>();
  private ghostNode: TreeGhostNode | null = null;
  private renamingNode: TreeGhostNode | null = null;
  private menuAnchor: { x: number; y: number } | null = null;
  private menuTarget: ExplorerMenuTarget | null = null;
  private menuMultiSelect = false;
  private sortOrder: FileSortOrder;
  private autoReveal: boolean;
  private vaultPath: string | null;
  private disposed = false;

  constructor(options: FileExplorerControllerOptions = {}) {
    this.options = options;
    this.vaultPath = options.vaultPath ?? null;
    this.openFolders = new Set(options.initialOpenFolders ?? []);
    this.sortOrder = options.initialSortOrder ?? "name-asc";
    this.autoReveal = options.initialAutoReveal ?? false;
  }

  subscribe(listener: (snapshot: FileExplorerSnapshot) => void): () => void {
    if (this.disposed) return () => {};
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  getSnapshot(): FileExplorerSnapshot {
    const targetNode = this.menuTarget?.node ?? null;
    const isBookmarked =
      targetNode && this.options.isBookmarked ? this.options.isBookmarked(targetNode.path) : false;
    return {
      treeIndex: this.treeIndex,
      openFolders: this.openFolders,
      selectedIds: this.selectedIds,
      anchorId: this.anchorId,
      focusedId: this.focusedId,
      cutIds: this.cutIds,
      ghostNode: this.ghostNode,
      renamingNode: this.renamingNode,
      menu: {
        open: this.menuTarget !== null,
        anchor: this.menuAnchor,
        targetKind: this.menuTarget?.kind ?? null,
        isMultiSelect: this.menuMultiSelect,
        canPaste: canPasteCutItems(this.cutItems, this.menuTarget),
        showBookmark: Boolean(targetNode?.path && this.options.onToggleBookmark),
        isBookmarked,
      },
      sortOrder: this.sortOrder,
      autoReveal: this.autoReveal,
    };
  }

  getTreeIndex(): ExplorerTreeIndex { return this.treeIndex; }
  getOpenFolders(): Set<string> { return this.openFolders; }
  getSelectedIds(): Set<string> { return this.selectedIds; }
  getSortOrder(): FileSortOrder { return this.sortOrder; }
  getAutoReveal(): boolean { return this.autoReveal; }
  setVaultPath(vaultPath: string | null): void { this.vaultPath = vaultPath; }

  setTreeIndex(index: ExplorerTreeIndex): void {
    if (this.disposed || index === this.treeIndex) return;
    this.treeIndex = index;
    this.emit();
  }
  setSortOrder(order: FileSortOrder): void {
    if (this.disposed || order === this.sortOrder) return;
    this.sortOrder = order;
    this.emit();
  }
  setAutoReveal(autoReveal: boolean): void {
    if (this.disposed || autoReveal === this.autoReveal) return;
    this.autoReveal = autoReveal;
    this.emit();
  }
  setOpenFolders(nextFolders: Iterable<string>, notify = true): void {
    if (this.disposed) return;
    const next = nextFolders instanceof Set ? new Set(nextFolders) : new Set(nextFolders);
    if (sameStringSet(next, this.openFolders)) return;
    this.openFolders = next;
    if (notify) this.options.onOpenFoldersChange?.(next);
    this.emit();
  }
  openFolder(relPath: string): void {
    if (this.disposed || !relPath) return;
    const next = addOpenFolderAncestors(this.openFolders, relPath);
    if (!next) return;
    this.openFolders = next;
    this.options.onOpenFoldersChange?.(next);
    this.emit();
  }
  toggleFolder(relPath: string): void {
    if (this.disposed || !relPath) return;
    const next = new Set(this.openFolders);
    if (next.has(relPath)) next.delete(relPath);
    else next.add(relPath);
    this.openFolders = next;
    this.options.onOpenFoldersChange?.(next);
    this.emit();
  }
  expandOrCollapseAll(): void {
    if (this.disposed) return;
    if (this.openFolders.size > 0) { this.setOpenFolders(new Set()); return; }
    const cols = this.treeIndex.columns;
    const all = new Set<string>();
    for (let row = 0; row < cols.count; row += 1) {
      if ((cols.flags[row]! & 1) !== 0) all.add(cols.paths[row]!);
    }
    this.setOpenFolders(all);
  }
  setSelection(ids: Iterable<string>): void {
    if (this.disposed) return;
    const next = new Set(ids);
    if (sameStringSet(next, this.selectedIds)) return;
    this.selectedIds = next;
    this.options.onSelectionChange?.(next);
    this.emit();
  }
  selectOne(id: string): void {
    if (this.disposed) return;
    if (this.selectedIds.size === 1 && this.selectedIds.has(id) && this.anchorId === id && this.focusedId === id) return;
    this.selectedIds = new Set([id]);
    this.anchorId = id;
    this.focusedId = id;
    this.options.onSelectionChange?.(this.selectedIds);
    this.emit();
  }
  revealPath(relPath: string): void {
    if (this.disposed || !relPath) return;
    const parent = dirname(relPath);
    if (parent) this.openFolder(parent);
    this.selectOne(relPath);
  }
  setFocusedNode(node: FlatTreeNode | null): void {
    if (this.disposed) return;
    this.focusedNode = node;
    this.focusedId = node?.path ?? null;
  }
  notifyMenuChanged(): void { if (!this.disposed && this.menuTarget) this.emit(); }

  private visiblePaths(): string[] {
    const rows = filterVisibleRows(this.treeIndex.columns, this.openFolders);
    const paths = this.treeIndex.columns.paths;
    const result: string[] = [];
    for (let i = 0; i < rows.length; i += 1) result.push(paths[rows[i]!]!);
    return result;
  }

  private selectedNodes(fallback?: FlatTreeNode): FlatTreeNode[] {
    const nodes: FlatTreeNode[] = [];
    for (const id of this.selectedIds) {
      const found = this.treeIndex.getByPath(id);
      if (found) nodes.push(found);
    }
    if (nodes.length === 0 && fallback) nodes.push(fallback);
    return nodes;
  }

  private deriveParentContext(target?: FlatTreeNode): { parentPath: string; depth: number } {
    const activePath = this.options.getActiveNotePath?.()?.path;
    const node =
      target ??
      this.focusedNode ??
      (activePath ? this.treeIndex.getByPath(activePath) : undefined);
    return node ? parentContextFor(node) : { parentPath: "", depth: 0 };
  }

  private deriveParentContextFromMenu(): { parentPath: string; depth: number } {
    if (!this.menuTarget || this.menuTarget.kind === "root" || !this.menuTarget.node) {
      return { parentPath: "", depth: 0 };
    }
    return this.deriveParentContext(this.menuTarget.node);
  }

  private applySelectionForEvent(
    node: FlatTreeNode,
    modifiers: { altKey?: boolean; shiftKey?: boolean },
  ): void {
    const result = computeNextSelection(node, modifiers, {
      selectedIds: this.selectedIds,
      anchorId: this.anchorId,
      visiblePaths: () => this.visiblePaths(),
    });
    this.selectedIds = result.selectedIds;
    this.anchorId = result.anchorId;
    this.focusedId = node.path;
    this.options.onSelectionChange?.(result.selectedIds);
    this.emit();
  }

  private openNode(node: FlatTreeNode, mode: LeafMode): void {
    if (this.options.onOpenNode) {
      void this.options.onOpenNode(node, mode);
      return;
    }
    const targetPath = node.kind === "folder" ? folderUriFor(node.path) : node.path;
    void this.options.onOpenCreatedNote?.({ name: node.name, path: targetPath, mode });
  }

  onTreeSelect(node: FlatTreeNode, event: MouseEvent | KeyboardEvent): void {
    this.focusedNode = node;
    const mode = event instanceof MouseEvent ? (leafModeForEvent(event) ?? "current") : "current";
    if (mode === "current") {
      this.applySelectionForEvent(node, { altKey: event.altKey, shiftKey: event.shiftKey });
    }
    this.openNode(node, mode);
  }

  onTreeAuxClick(node: FlatTreeNode, event: MouseEvent): void {
    if (event.button !== 1) return;
    this.focusedNode = node;
    this.openNode(node, "tab");
  }

  onTreeFolderToggle(node: FlatTreeNode, event: MouseEvent | KeyboardEvent): void {
    this.focusedNode = node;
    this.applySelectionForEvent(node, { altKey: event.altKey, shiftKey: event.shiftKey });
    this.toggleFolder(node.path);
  }

  onTreeContextMenu(node: FlatTreeNode, event: MouseEvent): void {
    this.focusedNode = node;
    const isMulti = this.selectedIds.size > 1 && this.selectedIds.has(node.path);
    if (!this.selectedIds.has(node.path)) {
      this.selectedIds = new Set([node.path]);
      this.options.onSelectionChange?.(this.selectedIds);
    }
    this.focusedId = node.path;
    this.menuAnchor = { x: event.clientX, y: event.clientY };
    this.menuTarget = { kind: node.kind === "folder" ? "folder" : "file", node };
    this.menuMultiSelect = isMulti;
    this.emit();
  }

  onTreeBackgroundContextMenu(event: MouseEvent): void {
    this.menuAnchor = { x: event.clientX, y: event.clientY };
    this.menuTarget = { kind: "root", node: null };
    this.menuMultiSelect = false;
    this.emit();
  }

  closeMenu(): void {
    if (!this.menuTarget && !this.menuAnchor) return;
    this.menuAnchor = null;
    this.menuTarget = null;
    this.menuMultiSelect = false;
    this.emit();
  }

  startFolderInline(ctx?: { parentPath: string; depth: number }): void {
    const targetCtx = ctx ?? this.deriveParentContext();
    if (targetCtx.parentPath) this.openFolder(targetCtx.parentPath);
    this.ghostNode = {
      id: GHOST_ID, name: "", isFolder: true, depth: targetCtx.depth,
      parentPath: targetCtx.parentPath, parentRelPath: targetCtx.parentPath, isEditing: true,
    };
    this.emit();
  }
  startRenameForNode(node: FlatTreeNode): void {
    this.renamingNode = {
      id: node.path, name: node.name, isFolder: node.kind === "folder",
      depth: node.depth, parentPath: node.path, isEditing: true,
    };
    this.emit();
  }
  createUntitledNote(parentPath?: string): Promise<void> {
    const parent = parentPath !== undefined ? parentPath : this.deriveParentContext().parentPath;
    return runCreateUntitledNote({
      parent, getEndpoints: this.options.getEndpoints, openFolder: (p) => this.openFolder(p),
      onOpenCreatedNote: this.options.onOpenCreatedNote, onRefreshTree: this.options.onRefreshTree,
    });
  }
  async commitGhostEdit(node: TreeGhostNode, rawName: string): Promise<void> {
    this.ghostNode = null;
    this.emit();
    await runCommitGhostEdit({
      node, rawName, getEndpoints: this.options.getEndpoints, openFolder: (p) => this.openFolder(p),
      onOpenCreatedNote: this.options.onOpenCreatedNote, onRefreshTree: this.options.onRefreshTree,
    });
  }
  cancelGhostEdit(): void { if (!this.ghostNode) return; this.ghostNode = null; this.emit(); }
  async commitRename(node: TreeGhostNode, rawName: string): Promise<void> {
    const target = this.treeIndex.getByPath(node.parentPath ?? node.id);
    this.renamingNode = null;
    this.emit();
    await runCommitRename({
      node, rawName, target, getEndpoints: this.options.getEndpoints,
      onRenameNode: this.options.onRenameNode, openFolder: (p) => this.openFolder(p),
      onRefreshTree: this.options.onRefreshTree,
    });
  }
  cancelRename(): void { if (!this.renamingNode) return; this.renamingNode = null; this.emit(); }
  copySelectedPaths(): Promise<void> {
    if (this.selectedIds.size === 0) return Promise.resolve();
    return writeExplorerClipboard(
      this.selectedNodes().map((n) => n.path).join("\n"),
      this.options.writeClipboard, this.options.getEndpoints,
    );
  }
  private menuTargetNode(): FlatTreeNode | null {
    return !this.menuTarget || this.menuTarget.kind === "root" ? null : this.menuTarget.node;
  }
  onMenuNewNote(): void {
    const ctx = this.deriveParentContextFromMenu();
    this.closeMenu();
    setTimeout(() => void this.createUntitledNote(ctx.parentPath), 0);
  }
  onMenuNewFolder(): void {
    const ctx = this.deriveParentContextFromMenu();
    this.closeMenu();
    setTimeout(() => this.startFolderInline(ctx), 0);
  }
  onMenuCut(): void {
    const node = this.menuTargetNode();
    if (!node) return;
    const sources = this.selectedIds.size > 1 && this.selectedIds.has(node.path) ? this.selectedNodes(node) : [node];
    this.cutItems = sources.map((item) => ({ path: item.path, isFolder: item.kind === "folder" }));
    this.cutIds = new Set(this.cutItems.map((item) => item.path));
    this.closeMenu();
  }
  async onMenuPaste(): Promise<void> {
    const target = this.menuTarget;
    if (!target || target.kind === "file") return;
    const destPath = target.kind === "folder" ? (target.node?.path ?? "") : "";
    const sourcePaths = this.cutItems.map((item) => item.path);
    this.closeMenu();
    const moved = await runPastePaths({
      sourcePaths, destPath, onPathsMoved: this.options.onPathsMoved,
      getEndpoints: this.options.getEndpoints, onRefreshTree: this.options.onRefreshTree,
    });
    if (moved) {
      this.cutItems = [];
      this.cutIds = new Set();
      if (destPath) this.openFolder(destPath);
      this.emit();
    }
  }
  onMenuRename(): void { const node = this.menuTargetNode(); if (!node) return; this.closeMenu(); this.startRenameForNode(node); }
  onMenuDelete(): void {
    const node = this.menuTargetNode();
    if (!node) return;
    const sources = this.selectedIds.size > 1 && this.selectedIds.has(node.path) ? this.selectedNodes(node) : [node];
    this.closeMenu();
    this.options.onRequestDelete?.(sources.map((n) => ({ path: n.path, name: n.name })));
  }
  onMenuCopyPath(): Promise<void> { return this.onMenuCopyAs("path"); }
  onMenuCopyAs(format: ExplorerCopyAsFormat): Promise<void> {
    const node = this.menuTargetNode();
    if (!node) return Promise.resolve();
    const text = formatExplorerCopyText(format, node, this.vaultPath);
    this.closeMenu();
    return writeExplorerClipboard(text, this.options.writeClipboard, this.options.getEndpoints);
  }
  onMenuBookmark(): void {
    const node = this.menuTargetNode();
    if (!node) return;
    const kind = node.kind === "folder" ? "folder" : "file";
    this.closeMenu();
    void this.options.onToggleBookmark?.(node.path, kind);
  }
  onToolbarSortOrderChange(order: FileSortOrder): void { this.setSortOrder(order); this.options.onSortOrderChange?.(order); }
  onToolbarToggleAutoReveal(): void {
    const next = !this.autoReveal;
    this.setAutoReveal(next);
    this.options.onToggleAutoReveal?.(next);
  }
  dispose(): void { if (this.disposed) return; this.disposed = true; this.listeners.clear(); }
  private emit(): void {
    if (this.disposed) return;
    const snap = this.getSnapshot();
    for (const listener of this.listeners) listener(snap);
  }
}
