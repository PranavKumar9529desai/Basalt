import {
  findVirtualIndexForPath,
  isAppendOnlyOrder,
  sparseIndexForPath,
  stepGridCursor,
} from "./folderKeyNav";
import {
  buildPreviewSlots,
  folderTileLabel,
  isFolderChild,
} from "./folderSlots";
import {
  buildVaultFolderRows,
  filterMovablePaths,
  folderMoveOptions,
  resolveMoveTargets,
} from "./folderMoveCore";
import {
  FolderSparseWindow,
  type FolderSparseEntry,
} from "./folderSparseWindow";
import { FOLDER_WINDOW_SIZE, type FolderViewWindowPort } from "./folderWindow";
import {
  computeEdgeScrollVelocity,
  computeVirtualSlotRect,
  hitTestGridCard,
  hitTestVirtualGrid,
  nearestGridCardPath,
  nearestVirtualGridCardPath,
} from "./gridDragGeometry";
import {
  advanceDragSession,
  canMovePathIntoFolder,
  createPendingDragSession,
  orderItemsByPaths,
  reorderPaths,
  reorderSelectedPaths,
  resolveGridDropOutcome,
  samePathOrder,
} from "./gridDragCore";
import type {
  FolderDropZoneAxis,
  GridCardSnapshot,
  GridDragItem,
  VirtualGridLayout,
} from "./gridDragTypes";
import { computeCardGridLayout } from "./gridLayout";
import { pathForRowKey, rowKey } from "./rowIdentity";
import type {
  FolderPathRow,
  FolderViewResult,
} from "../types";
import type {
  PatchFolderViewInput,
  ResetFolderViewInput,
  RunFolderWindowInput,
} from "./folderWindow";

export interface FolderViewRuntimeOptions {
  pageSize?: number;
  cursor?: number | null;
  port?: FolderViewWindowPort;
}

export interface FolderViewRuntimeSnapshot {
  readonly cursor: number | null;
  readonly totalCount: number;
  readonly loadedCount: number;
  readonly loadedPages: number[];
}

/** Minimal layout parameters accepted by virtual-grid hit testing. */
type GridLayoutInput = Pick<
  VirtualGridLayout,
  "columnCount" | "itemWidth" | "itemHeight" | "gap" | "paddingInline" | "paddingTop"
>;

/**
 * Vault-scoped pure folder-view controller: sparse window paging/eviction,
 * cursor stepping, card-grid layout and drag geometry, folder move target
 * rules, preview slots, and row identity. React cards, thumbnails, and host
 * endpoint IO stay outside the runtime entry.
 */
export class FolderViewRuntimeController {
  private readonly sparse: FolderSparseWindow<FolderSparseEntry>;
  private readonly pageSize: number;
  private readonly port: FolderViewWindowPort | undefined;
  private cursorIndex: number | null;
  private disposed = false;

  constructor(options: FolderViewRuntimeOptions = {}) {
    this.pageSize = options.pageSize ?? FOLDER_WINDOW_SIZE;
    this.sparse = new FolderSparseWindow<FolderSparseEntry>(this.pageSize);
    this.port = options.port;
    this.cursorIndex = options.cursor ?? null;
  }

  private get active(): boolean {
    return !this.disposed;
  }

  getSnapshot(): FolderViewRuntimeSnapshot {
    return {
      cursor: this.cursorIndex,
      totalCount: this.sparse.totalCount,
      loadedCount: this.sparse.loadedCount,
      loadedPages: this.sparse.loadedPageOffsets(),
    };
  }

  // --- Sparse window paging ---

  setPage(
    offset: number,
    items: readonly FolderSparseEntry[],
    totalCount?: number,
  ): void {
    if (!this.active) return;
    this.sparse.setPage(offset, items, totalCount);
  }

  getEntry(index: number): FolderSparseEntry | undefined {
    return this.sparse.get(index);
  }

  indexForPath(path: string): number {
    return this.sparse.indexForPath(path);
  }

  evictOutsideViewport(
    start: number,
    end: number,
    retainPages: number,
  ): number {
    if (!this.active) return 0;
    return this.sparse.evictOutsideViewport(start, end, retainPages);
  }

  loadedPageOffsets(): number[] {
    return this.sparse.loadedPageOffsets();
  }

  get totalCount(): number {
    return this.sparse.totalCount;
  }

  get loadedCount(): number {
    return this.sparse.loadedCount;
  }

  // --- Cursor navigation ---

  getCursor(): number | null {
    return this.cursorIndex;
  }

  setCursor(index: number | null): void {
    if (!this.active) return;
    this.cursorIndex = index;
  }

  stepCursor(count: number, cols: number, key: string): number | null {
    const next = stepGridCursor(count, cols, this.cursorIndex, key);
    if (this.active && next !== null) this.cursorIndex = next;
    return next;
  }

  findVirtualIndex(
    totalCount: number,
    entryAt: (index: number) => { path: string } | undefined,
    path: string,
  ): number {
    return findVirtualIndexForPath(totalCount, entryAt, path);
  }

  sparseIndexForPath(
    sparseItems: readonly ({ path: string } | undefined)[],
    path: string,
  ): number {
    return sparseIndexForPath(sparseItems, path);
  }

  isAppendOnlyOrder(
    previous: readonly string[],
    next: readonly string[],
  ): boolean {
    return isAppendOnlyOrder(previous, next);
  }

  // --- Layout, preview slots, and row identity ---

  computeGridLayout(containerWidth: number, cardSize?: number) {
    return computeCardGridLayout(containerWidth, cardSize);
  }

  buildPreviewSlots(previewChildren: readonly string[], childCount: number) {
    return buildPreviewSlots(previewChildren, childCount);
  }

  folderTileLabel(path: string | null): string {
    return folderTileLabel(path);
  }

  isFolderChild(path: string): boolean {
    return isFolderChild(path);
  }

  rowKey(row: Pick<FolderPathRow, "path">): string {
    return rowKey(row);
  }

  pathForRowKey(
    rows: readonly Pick<FolderPathRow, "path">[],
    key: string,
  ): string {
    return pathForRowKey(rows, key);
  }

  // --- Folder move rules ---

  filterMovablePaths(
    sourcePaths: readonly string[],
    targetFolderPath: string,
  ): string[] {
    return filterMovablePaths(sourcePaths, targetFolderPath);
  }

  buildVaultFolderRows(
    vaultFolderPaths: readonly string[] | undefined,
    localFolderRows: readonly FolderPathRow[],
  ): FolderPathRow[] {
    return buildVaultFolderRows(vaultFolderPaths, localFolderRows);
  }

  resolveMoveTargets(
    sources: readonly FolderPathRow[],
    candidateFolders: readonly FolderPathRow[],
  ): FolderPathRow[] {
    return resolveMoveTargets(sources, candidateFolders);
  }

  folderMoveOptions(folders: readonly FolderPathRow[]) {
    return folderMoveOptions(folders);
  }

  canMovePathIntoFolder(
    sourcePath: string,
    targetFolderPath: string,
    sourceIsFolder: boolean,
  ): boolean {
    return canMovePathIntoFolder(sourcePath, targetFolderPath, sourceIsFolder);
  }

  // --- Grid geometry and drag sessions ---

  computeVirtualSlotRect(
    path: string,
    index: number,
    layout: GridLayoutInput,
    origin: { left: number; top: number; scrollTop: number },
  ): GridCardSnapshot {
    return computeVirtualSlotRect(path, index, layout, origin);
  }

  computeEdgeScrollVelocity(
    clientY: number,
    containerTop: number,
    containerBottom: number,
    edgeZonePx?: number,
    maxSpeedPx?: number,
  ): number {
    return computeEdgeScrollVelocity(
      clientY,
      containerTop,
      containerBottom,
      edgeZonePx,
      maxSpeedPx,
    );
  }

  hitTestVirtualGrid(
    paths: readonly string[],
    layout: GridLayoutInput,
    origin: { left: number; top: number; scrollTop: number },
    clientX: number,
    clientY: number,
    axis: FolderDropZoneAxis = "both",
  ) {
    return hitTestVirtualGrid(
      paths,
      layout,
      origin,
      clientX,
      clientY,
      axis,
    );
  }

  nearestVirtualGridCardPath(
    paths: readonly string[],
    sourcePath: string,
    layout: GridLayoutInput,
    origin: { left: number; top: number; scrollTop: number },
    clientX: number,
    clientY: number,
  ): string | null {
    return nearestVirtualGridCardPath(
      paths,
      sourcePath,
      layout,
      origin,
      clientX,
      clientY,
    );
  }

  hitTestGridCard(
    cards: readonly GridCardSnapshot[],
    clientX: number,
    clientY: number,
    axis: FolderDropZoneAxis = "both",
  ) {
    return hitTestGridCard(cards, clientX, clientY, axis);
  }

  nearestGridCardPath(
    cards: readonly GridCardSnapshot[],
    sourcePath: string,
    clientX: number,
    clientY: number,
  ): string | null {
    return nearestGridCardPath(cards, sourcePath, clientX, clientY);
  }

  reorderPaths(
    paths: readonly string[],
    sourcePath: string,
    targetPath: string,
  ): string[] {
    return reorderPaths(paths, sourcePath, targetPath);
  }

  reorderSelectedPaths(
    paths: readonly string[],
    selectedPaths: readonly string[],
    targetPath: string,
  ): string[] {
    return reorderSelectedPaths(paths, selectedPaths, targetPath);
  }

  samePathOrder(a: readonly string[], b: readonly string[]): boolean {
    return samePathOrder(a, b);
  }

  orderItemsByPaths<T extends { path: string }>(
    items: readonly T[],
    orderedPaths: readonly string[],
    itemsByPath?: ReadonlyMap<string, T>,
  ): T[] {
    return orderItemsByPaths(items, orderedPaths, itemsByPath);
  }

  createPendingDragSession(
    item: GridDragItem,
    clientX: number,
    clientY: number,
    cardRect: DOMRect,
    fallbackWidth: number,
    fallbackHeight: number,
    baseOrder: string[],
    cards: readonly GridCardSnapshot[],
    movingPaths?: string[],
  ) {
    return createPendingDragSession(
      item,
      clientX,
      clientY,
      cardRect,
      fallbackWidth,
      fallbackHeight,
      baseOrder,
      cards,
      movingPaths,
    );
  }

  advanceDragSession<T extends GridDragItem>(
    session: ReturnType<typeof createPendingDragSession>,
    moveEvent: Pick<PointerEvent, "clientX" | "clientY">,
    itemsByPath: ReadonlyMap<string, T>,
    canReorder: boolean,
    canMoveToFolder: boolean,
    folderZoneAxis: FolderDropZoneAxis = "both",
    virtualLayout?: VirtualGridLayout,
  ) {
    return advanceDragSession(
      session,
      moveEvent,
      itemsByPath,
      canReorder,
      canMoveToFolder,
      folderZoneAxis,
      virtualLayout,
    );
  }

  resolveGridDropOutcome(
    session: ReturnType<typeof createPendingDragSession>,
    baseOrder: readonly string[],
    canReorder: boolean,
  ) {
    return resolveGridDropOutcome(session, baseOrder, canReorder);
  }

  // --- Injected host persistence port ---

  async runWindow(
    input: RunFolderWindowInput,
  ): Promise<FolderViewResult | undefined> {
    if (!this.active || !this.port) return undefined;
    const result = await this.port.runWindow(input);
    return this.active ? result : undefined;
  }

  async patchView(
    input: PatchFolderViewInput,
  ): Promise<FolderViewResult | undefined> {
    if (!this.active || !this.port) return undefined;
    const result = await this.port.patchView(input);
    return this.active ? result : undefined;
  }

  async resetView(
    input: ResetFolderViewInput,
  ): Promise<FolderViewResult | undefined> {
    if (!this.active || !this.port) return undefined;
    const result = await this.port.resetView(input);
    return this.active ? result : undefined;
  }

  reset(): void {
    if (!this.active) return;
    this.sparse.clear();
    this.cursorIndex = null;
  }

  dispose(): void {
    if (!this.active) return;
    this.disposed = true;
    this.sparse.clear();
    this.cursorIndex = null;
  }
}

export function createFolderViewRuntimeController(
  options?: FolderViewRuntimeOptions,
): FolderViewRuntimeController {
  return new FolderViewRuntimeController(options);
}
