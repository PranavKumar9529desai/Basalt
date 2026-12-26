/**
 * Boot-safe runtime entry (ADR-0150): pure folder-view controller (sparse
 * paging/eviction, grid layout/drag, navigation, move rules) and activation.
 * React views, thumbnails, CodeMirror previews, and endpoint IO stay behind
 * the lazy `index.ts` entry.
 */
import {
  createFolderViewRuntimeController,
  type FolderViewRuntimeController,
  type FolderViewRuntimeOptions,
  type FolderViewRuntimeSnapshot,
} from "./lib/folderViewRuntime";
import type {
  FolderDropZoneAxis,
  GridDragItem,
} from "./lib/gridDragTypes";
import type { FolderPathRow, FolderViewResult } from "./types";
import type {
  PatchFolderViewInput,
  ResetFolderViewInput,
  RunFolderWindowInput,
} from "./lib/folderWindow";

export type {
  FolderViewRuntimeController,
  FolderViewRuntimeOptions,
  FolderViewRuntimeSnapshot,
} from "./lib/folderViewRuntime";

export interface FolderViewRuntimeActivation {
  readonly id: "folder-view";
  readonly name: "folder-view";
  readonly controller: FolderViewRuntimeController;
  getSnapshot(): FolderViewRuntimeSnapshot;
  setPage(
    offset: number,
    items: readonly { path: string }[],
    totalCount?: number,
  ): void;
  getEntry(index: number): { path: string } | undefined;
  indexForPath(path: string): number;
  evictOutsideViewport(
    start: number,
    end: number,
    retainPages: number,
  ): number;
  getCursor(): number | null;
  setCursor(index: number | null): void;
  stepCursor(count: number, cols: number, key: string): number | null;
  computeGridLayout(containerWidth: number, cardSize?: number): {
    columnCount: number;
    cardWidth: number;
    cardHeight: number;
    rowStride: number;
    gridGap: number;
    gridPadding: number;
  };
  buildPreviewSlots(previewChildren: readonly string[], childCount: number): {
    kind: string;
    path?: string | null;
  }[];
  filterMovablePaths(
    sourcePaths: readonly string[],
    targetFolderPath: string,
  ): string[];
  resolveMoveTargets(
    sources: readonly FolderPathRow[],
    candidateFolders: readonly FolderPathRow[],
  ): FolderPathRow[];
  hitTestVirtualGrid(
    paths: readonly string[],
    layout: {
      columnCount: number;
      itemWidth: number;
      itemHeight: number;
      gap: number;
      paddingInline: number;
      paddingTop: number;
    },
    origin: { left: number; top: number; scrollTop: number },
    clientX: number,
    clientY: number,
    axis?: FolderDropZoneAxis,
  ): { hit: { path: string; inFolderZone: boolean } } | null;
  advancedDrop(
    session: ReturnType<
      FolderViewRuntimeController["createPendingDragSession"]
    >,
    moveEvent: Pick<PointerEvent, "clientX" | "clientY">,
    itemsByPath: ReadonlyMap<string, GridDragItem>,
    canReorder: boolean,
    canMoveToFolder: boolean,
  ): { dropTargetPath: string | null; liveOrder: string[] } | null;
  runWindow(
    input: RunFolderWindowInput,
  ): Promise<FolderViewResult | undefined>;
  patchView(
    input: PatchFolderViewInput,
  ): Promise<FolderViewResult | undefined>;
  resetView(
    input: ResetFolderViewInput,
  ): Promise<FolderViewResult | undefined>;
  reset(): void;
  dispose(): void;
}

export interface FolderViewRuntimeDescriptor {
  readonly id: "folder-view";
  readonly name: "folder-view";
  activate(options?: FolderViewRuntimeOptions): FolderViewRuntimeActivation;
}

export function activateFolderViewRuntime(
  options?: FolderViewRuntimeOptions,
): FolderViewRuntimeActivation {
  const controller = createFolderViewRuntimeController(options);
  return {
    id: "folder-view",
    name: "folder-view",
    controller,
    getSnapshot: () => controller.getSnapshot(),
    setPage: (offset, items, totalCount) =>
      controller.setPage(offset, items, totalCount),
    getEntry: (index) => controller.getEntry(index),
    indexForPath: (path) => controller.indexForPath(path),
    evictOutsideViewport: (start, end, retainPages) =>
      controller.evictOutsideViewport(start, end, retainPages),
    getCursor: () => controller.getCursor(),
    setCursor: (index) => controller.setCursor(index),
    stepCursor: (count, cols, key) => controller.stepCursor(count, cols, key),
    computeGridLayout: (containerWidth, cardSize) =>
      controller.computeGridLayout(containerWidth, cardSize),
    buildPreviewSlots: (previewChildren, childCount) =>
      controller.buildPreviewSlots(previewChildren, childCount),
    filterMovablePaths: (sourcePaths, targetFolderPath) =>
      controller.filterMovablePaths(sourcePaths, targetFolderPath),
    resolveMoveTargets: (sources, candidateFolders) =>
      controller.resolveMoveTargets(sources, candidateFolders),
    hitTestVirtualGrid: (
      paths,
      layout,
      origin,
      clientX,
      clientY,
      axis,
    ) => controller.hitTestVirtualGrid(paths, layout, origin, clientX, clientY, axis),
    advancedDrop: (session, moveEvent, itemsByPath, canReorder, canMoveToFolder) =>
      controller.advanceDragSession(
        session,
        moveEvent,
        itemsByPath,
        canReorder,
        canMoveToFolder,
      ),
    runWindow: (input) => controller.runWindow(input),
    patchView: (input) => controller.patchView(input),
    resetView: (input) => controller.resetView(input),
    reset: () => controller.reset(),
    dispose: () => controller.dispose(),
  };
}

export const folderViewRuntimeDescriptor: FolderViewRuntimeDescriptor = Object.freeze({
  id: "folder-view",
  name: "folder-view",
  activate: activateFolderViewRuntime,
});
