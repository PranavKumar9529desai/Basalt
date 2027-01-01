/**
 * Native virtualized file tree over the columnar `VaultTreeIndex`
 * (ADR-0151). Uses `@tanstack/virtual-core`, pure `@workspace/icons` SVGs,
 * and `mountVanillaInput` for inline create/rename with zero React.
 *
 * Rows strictly follow Rust's pre-order DFS column order; this module only
 * filters ancestor visibility via `filterVisibleRows` and materializes
 * `FlatTreeNode` wrappers for the visible virtual window.
 */
import {
  Virtualizer,
  elementScroll,
  observeElementOffset,
  observeElementRect,
  type VirtualItem,
} from "@tanstack/virtual-core";
import { DisposableStore, stemOf } from "@workspace/utils/pure";
import {
  createEmptyTreeIndex,
  filterVisibleRows,
  type VaultTreeController,
} from "../../features/vault/runtime";
import type { FlatTreeNode } from "../../features/vault/types";
import { handleFileExplorerTreeKeyDown } from "./FileExplorerTreeKeys";
import {
  buildEmptyTreeState,
  createMountedRow,
  createRowIcon,
  destroyRowInlineInput,
  displayLabelFor,
  LABEL_CLASS,
  leafDisplayKind,
  mountRowInlineInput,
  ROW_BASE_CLASS,
  ROW_EDITING_CLASS,
  ROW_IDLE_CLASS,
  ROW_SELECTED_CLASS,
  resolveLeafIcon,
  teardownMountedRow,
  TREE_ROW_HEIGHT,
  updateRowChevron,
  updateRowIndentGuides,
  type LeafIconViews,
  type MountedRow,
  type RowEntry,
  type RowEventHandlers,
  type TreeGhostNode,
} from "./FileExplorerTreeRow";

export { TREE_ROW_HEIGHT, type LeafIconViews, type TreeGhostNode };

type VaultTreeIndexLike = ReturnType<VaultTreeController["getSnapshot"]>["treeIndex"];

export interface FileExplorerTreeState {
  readonly treeIndex: VaultTreeIndexLike;
  readonly openFolders: ReadonlySet<string>;
  readonly selectedIds: ReadonlySet<string>;
  readonly cutIds?: ReadonlySet<string>;
  readonly focusedId?: string | null;
  readonly ghostNode?: TreeGhostNode | null;
  readonly renamingNode?: TreeGhostNode | null;
  readonly views?: LeafIconViews;
}

export interface FileExplorerTreeCallbacks {
  onSelect: (node: FlatTreeNode, event: MouseEvent | KeyboardEvent) => void;
  onToggleExpand: (node: FlatTreeNode, event: MouseEvent | KeyboardEvent) => void;
  onAuxClick?: (node: FlatTreeNode, event: MouseEvent) => void;
  onContextMenu?: (node: FlatTreeNode, event: MouseEvent) => void;
  onBackgroundContextMenu?: (event: MouseEvent) => void;
  onCommitEdit?: (node: TreeGhostNode, newName: string) => void;
  onCancelEdit?: (node: TreeGhostNode) => void;
  onCommitRename?: (node: TreeGhostNode, newName: string) => void;
  onCancelRename?: (node: TreeGhostNode) => void;
  onDragStart?: (node: FlatTreeNode, event: PointerEvent) => void;
  onFocusNode?: (node: FlatTreeNode) => void;
  onRenameRequest?: (node: FlatTreeNode) => void;
  onCopySelection?: () => void;
}

export interface FileExplorerTreeHandle {
  readonly element: HTMLDivElement;
  update(next: Partial<FileExplorerTreeState>): void;
  focusSelected(): void;
  getVisibleCount(): number;
  destroy(): void;
}

function computeGhostInsertIndex(
  index: VaultTreeIndexLike,
  visibleRows: Uint32Array,
  ghost: TreeGhostNode,
): number {
  const parentRel = ghost.parentRelPath ?? ghost.parentPath ?? "";
  const paths = index.columns.paths;
  const depths = index.columns.depth;
  if (parentRel) {
    for (let i = 0; i < visibleRows.length; i += 1) {
      if (paths[visibleRows[i]!] === parentRel) return i + 1;
    }
    return visibleRows.length;
  }
  for (let i = visibleRows.length - 1; i >= 0; i -= 1) {
    if (depths[visibleRows[i]!] === 0) return i + 1;
  }
  return 0;
}

function makeFallbackTreeNode(entry: RowEntry): FlatTreeNode {
  return entry.ghost
    ? {
        name: entry.ghost.name,
        path: entry.ghost.id,
        kind: entry.ghost.isFolder ? "folder" : "file",
        depth: entry.ghost.depth,
        childCount: 0,
      }
    : {
        name: entry.name,
        path: entry.path,
        kind: entry.isFolder ? "folder" : "file",
        depth: entry.depth,
        childCount: 0,
      };
}

export function mountFileExplorerTree(
  containerEl: HTMLElement,
  initialState: FileExplorerTreeState,
  callbacks: FileExplorerTreeCallbacks,
): FileExplorerTreeHandle {
  const disposables = new DisposableStore();
  let state: FileExplorerTreeState = {
    treeIndex: initialState.treeIndex ?? createEmptyTreeIndex(),
    openFolders: initialState.openFolders,
    selectedIds: initialState.selectedIds,
    cutIds: initialState.cutIds,
    focusedId: initialState.focusedId ?? null,
    ghostNode: initialState.ghostNode ?? null,
    renamingNode: initialState.renamingNode ?? null,
    views: initialState.views,
  };

  let visibleRows: Uint32Array = new Uint32Array(0);
  let ghostInsertAt = -1;
  let lastIndexVersion = -1;
  let lastIndexRef: VaultTreeIndexLike | null = null;
  let lastOpenFoldersRef: ReadonlySet<string> | null = null;
  let lastSelectedId: string | null = null;
  let destroyed = false;

  const scroller = document.createElement("div");
  scroller.setAttribute("data-scroll-host", "file-tree");
  scroller.className = "flex-1 h-full overflow-y-auto overflow-x-hidden";

  const treeEl = document.createElement("div");
  treeEl.setAttribute("role", "tree");
  treeEl.setAttribute("aria-label", "File tree");
  treeEl.style.position = "relative";

  const emptyEl = buildEmptyTreeState();
  const mountedRows = new Map<string, MountedRow>();

  const recomputeVisible = (force = false) => {
    const index = state.treeIndex;
    const openChanged = state.openFolders !== lastOpenFoldersRef;
    const indexChanged =
      index !== lastIndexRef || index.version !== lastIndexVersion;
    if (force || openChanged || indexChanged) {
      visibleRows = filterVisibleRows(index.columns, state.openFolders);
      lastIndexRef = index;
      lastIndexVersion = index.version;
      lastOpenFoldersRef = state.openFolders;
    }
    ghostInsertAt = state.ghostNode
      ? computeGhostInsertIndex(index, visibleRows, state.ghostNode)
      : -1;
  };

  const totalCount = (): number =>
    visibleRows.length + (state.ghostNode ? 1 : 0);

  const entryAt = (virtualIndex: number): RowEntry | null => {
    if (state.ghostNode && virtualIndex === ghostInsertAt) {
      const ghost = state.ghostNode;
      const icon = resolveLeafIcon(state.views, ghost.isFolder, ghost.id, undefined);
      return {
        kind: "ghost",
        key: ghost.id,
        treeRow: -1,
        depth: ghost.depth,
        name: ghost.name,
        path: ghost.id,
        isFolder: ghost.isFolder,
        leafKind: leafDisplayKind(ghost.isFolder, undefined, ghost.name),
        glyph: icon.glyph,
        accent: icon.accent,
        ghost,
      };
    }
    const offset =
      state.ghostNode && virtualIndex > ghostInsertAt ? virtualIndex - 1 : virtualIndex;
    if (offset < 0 || offset >= visibleRows.length) return null;
    const row = visibleRows[offset]!;
    const cols = state.treeIndex.columns;
    const isFolder = (cols.flags[row]! & 1) !== 0;
    const path = cols.paths[row]!;
    const name = cols.names[row]!;
    const node = state.treeIndex.nodeAt(row);
    const icon = resolveLeafIcon(state.views, isFolder, path, node.leafKind);
    return {
      kind: "tree",
      key: path,
      treeRow: row,
      depth: cols.depth[row]!,
      name,
      path,
      isFolder,
      leafKind: leafDisplayKind(isFolder, node.leafKind, name),
      glyph: icon.glyph,
      accent: icon.accent,
    };
  };

  const findVirtualIndexByPath = (targetPath: string): number => {
    const paths = state.treeIndex.columns.paths;
    for (let i = 0; i < visibleRows.length; i += 1) {
      if (paths[visibleRows[i]!] === targetPath) {
        return state.ghostNode && i >= ghostInsertAt ? i + 1 : i;
      }
    }
    if (state.ghostNode && state.ghostNode.id === targetPath) {
      return ghostInsertAt;
    }
    return -1;
  };

  const nodeForEntry = (entry: RowEntry): FlatTreeNode =>
    entry.kind === "ghost"
      ? makeFallbackTreeNode(entry)
      : state.treeIndex.nodeAt(entry.treeRow);

  const handlers: RowEventHandlers = {
    nodeForEntry,
    onSelect: (node, event) => callbacks.onSelect(node, event),
    onToggleExpand: (node, event) => callbacks.onToggleExpand(node, event),
    onAuxClick: callbacks.onAuxClick,
    onContextMenu: callbacks.onContextMenu,
    onDragStart: callbacks.onDragStart,
    onCommitEdit: callbacks.onCommitEdit,
    onCancelEdit: callbacks.onCancelEdit,
    onCommitRename: callbacks.onCommitRename,
    onCancelRename: callbacks.onCancelRename,
    isDestroyed: () => destroyed,
  };

  const syncRowRecord = (record: MountedRow, entry: RowEntry, vItem: VirtualItem) => {
    record.entry = entry;
    record.wrapper.style.transform = `translateY(${vItem.start}px)`;

    const renaming = state.renamingNode;
    const isRenameTarget =
      entry.kind === "tree" &&
      renaming !== null &&
      renaming !== undefined &&
      (renaming.id === entry.path || renaming.parentPath === entry.path);
    const isEditing =
      (entry.kind === "ghost" && Boolean(entry.ghost?.isEditing)) || isRenameTarget;
    const isOpen = entry.isFolder && state.openFolders.has(entry.path);
    const isSelected = state.selectedIds.has(entry.path);
    const isCut = state.cutIds?.has(entry.path) ?? false;
    const displayName = displayLabelFor(entry.name, entry.isFolder, entry.leafKind);
    const isTabStop =
      !isEditing &&
      (state.focusedId === entry.path ||
        (state.focusedId == null && isSelected) ||
        (state.focusedId == null && state.selectedIds.size === 0 && vItem.index === 0));

    record.row.className = `${ROW_BASE_CLASS} ${
      isEditing ? ROW_EDITING_CLASS : isSelected ? ROW_SELECTED_CLASS : ROW_IDLE_CLASS
    }${isCut ? " opacity-60" : ""}`;
    record.row.setAttribute("aria-label", entry.path || displayName);
    record.row.setAttribute("aria-selected", String(isSelected));
    if (entry.isFolder) record.row.setAttribute("aria-expanded", String(isOpen));
    else record.row.removeAttribute("aria-expanded");
    record.row.setAttribute("data-leaf-kind", entry.leafKind);
    record.row.setAttribute("data-tree-path", entry.path);
    record.row.tabIndex = isEditing ? -1 : isTabStop ? 0 : -1;

    updateRowIndentGuides(record, entry.depth);
    updateRowChevron(record, entry.isFolder, isOpen, displayName, handlers);

    const iconKey = `${entry.accent ? "a" : "m"}:${entry.glyph}`;
    if (record.renderedIconKey !== iconKey) {
      record.renderedIconKey = iconKey;
      const icon = createRowIcon(entry.glyph, entry.accent);
      record.iconSlot.replaceChildren(...(icon ? [icon] : []));
    }

    if (isEditing) {
      const target = isRenameTarget ? renaming! : entry.ghost!;
      const initialValue = isRenameTarget
        ? renaming!.isFolder
          ? renaming!.name
          : stemOf(renaming!.name)
        : target.name;
      mountRowInlineInput(record, target, initialValue, isRenameTarget, handlers);
      return;
    }

    if (record.renderedEditing) destroyRowInlineInput(record);
    if (!record.labelEl) {
      const span = document.createElement("span");
      record.row.appendChild(span);
      record.labelEl = span;
    }
    record.labelEl.className = `${LABEL_CLASS} ${isSelected ? "font-medium" : "font-normal"}`;
    if (record.labelEl.textContent !== displayName) {
      record.labelEl.textContent = displayName;
    }
  };

  let virtualizer!: Virtualizer<HTMLDivElement, HTMLDivElement>;

  const renderRows = () => {
    if (destroyed) return;
    const count = totalCount();
    if (count === 0) {
      for (const record of mountedRows.values()) teardownMountedRow(record);
      mountedRows.clear();
      if (treeEl.parentElement === scroller) treeEl.remove();
      if (emptyEl.parentElement !== scroller) scroller.appendChild(emptyEl);
      return;
    }
    if (emptyEl.parentElement === scroller) emptyEl.remove();
    if (treeEl.parentElement !== scroller) scroller.appendChild(treeEl);
    treeEl.style.height = `${virtualizer.getTotalSize()}px`;

    const seen = new Set<string>();
    for (const vItem of virtualizer.getVirtualItems()) {
      const entry = entryAt(vItem.index);
      if (!entry) continue;
      seen.add(entry.key);
      let record = mountedRows.get(entry.key);
      if (!record) {
        record = createMountedRow(entry, handlers);
        mountedRows.set(entry.key, record);
        treeEl.appendChild(record.wrapper);
      }
      syncRowRecord(record, entry, vItem);
    }
    for (const [key, record] of mountedRows) {
      if (seen.has(key)) continue;
      mountedRows.delete(key);
      teardownMountedRow(record);
    }
  };

  const scrollToSelectedIfChanged = () => {
    const selectedId =
      state.selectedIds.size === 1
        ? (state.selectedIds.values().next().value ?? null)
        : null;
    if (selectedId === lastSelectedId) return;
    lastSelectedId = selectedId;
    if (!selectedId) return;
    const idx = findVirtualIndexByPath(selectedId);
    if (idx >= 0) virtualizer.scrollToIndex(idx, { align: "auto" });
  };

  const moveFocusToIndex = (targetIdx: number, event: KeyboardEvent) => {
    const count = totalCount();
    if (targetIdx < 0 || targetIdx >= count) return;
    const entry = entryAt(targetIdx);
    if (!entry || entry.kind === "ghost") return;
    virtualizer.scrollToIndex(targetIdx, { align: "auto" });
    const node = nodeForEntry(entry);
    callbacks.onFocusNode?.(node);
    callbacks.onSelect(node, event);
    renderRows();
    mountedRows.get(entry.key)?.row.focus();
  };

  const findActiveVirtualIndex = (): number => {
    const activeEl = document.activeElement as HTMLElement | null;
    const rowPath = activeEl?.closest("[role='treeitem']")?.getAttribute("data-tree-path");
    if (rowPath) {
      const idx = findVirtualIndexByPath(rowPath);
      if (idx >= 0) return idx;
    }
    if (state.focusedId) {
      const idx = findVirtualIndexByPath(state.focusedId);
      if (idx >= 0) return idx;
    }
    if (state.selectedIds.size > 0) {
      const first = state.selectedIds.values().next().value;
      if (first) return findVirtualIndexByPath(first);
    }
    return -1;
  };

  disposables.addEventListener(scroller, "contextmenu", (raw) => {
    if (!callbacks.onBackgroundContextMenu) return;
    const event = raw as MouseEvent;
    const target = event.target as HTMLElement | null;
    if (target?.closest("[role='treeitem']")) return;
    event.preventDefault();
    callbacks.onBackgroundContextMenu(event);
  });
  disposables.addEventListener(scroller, "keydown", (raw) => {
    handleFileExplorerTreeKeyDown(raw as KeyboardEvent, {
      getTotalCount: totalCount,
      getSelectedCount: () => state.selectedIds.size,
      getOpenFolders: () => state.openFolders,
      findActiveIndex: findActiveVirtualIndex,
      entryAt,
      nodeForEntry,
      moveFocusToIndex,
      onSelect: (node, event) => callbacks.onSelect(node, event),
      onToggleExpand: (node, event) => callbacks.onToggleExpand(node, event),
      onRenameRequest: callbacks.onRenameRequest,
      onCopySelection: callbacks.onCopySelection,
    });
  });

  recomputeVisible(true);
  virtualizer = new Virtualizer<HTMLDivElement, HTMLDivElement>({
    count: totalCount(),
    getScrollElement: () => scroller,
    estimateSize: () => TREE_ROW_HEIGHT,
    overscan: 8,
    paddingStart: 8,
    paddingEnd: 8,
    initialRect: { width: 260, height: 600 },
    observeElementRect: (instance, cb) =>
      observeElementRect(instance, (rect) => {
        if (rect.width === 0 && rect.height === 0) return;
        cb(rect);
      }),
    observeElementOffset,
    scrollToFn: elementScroll,
    onChange: () => renderRows(),
  });

  containerEl.replaceChildren(scroller);
  const detachVirtualizer = virtualizer._didMount();
  virtualizer._willUpdate();
  scrollToSelectedIfChanged();
  renderRows();

  return {
    element: scroller,
    update(next) {
      if (destroyed) return;
      state = { ...state, ...next };
      recomputeVisible(false);
      virtualizer.setOptions({ ...virtualizer.options, count: totalCount() });
      virtualizer._willUpdate();
      scrollToSelectedIfChanged();
      renderRows();
    },
    focusSelected() {
      const idx = findActiveVirtualIndex();
      if (idx < 0) return;
      const entry = entryAt(idx);
      if (entry) mountedRows.get(entry.key)?.row.focus();
    },
    getVisibleCount() {
      return visibleRows.length;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      detachVirtualizer();
      disposables.dispose();
      for (const record of mountedRows.values()) teardownMountedRow(record);
      mountedRows.clear();
      scroller.remove();
    },
  };
}
