/** Settled card geometry captured at drag start, before live displacement moves slots. */
export interface GridCardSnapshot {
  path: string;
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Axis the folder inner zone spans: cards use both axes, list rows only height. */
export type FolderDropZoneAxis = "both" | "vertical";

/** Card under the pointer with the folder drop-zone verdict for that point. */
export interface GridCardHit {
  path: string;
  inFolderZone: boolean;
}

/** Deterministic layout parameters for O(1) virtual-slot hit-testing during drags. */
export interface VirtualGridLayout {
  columnCount: number;
  itemWidth: number;
  itemHeight: number;
  gap: number;
  paddingInline: number;
  paddingTop: number;
  /** Viewport X/Y of the scroll container's top-left corner, plus its live scrollTop. */
  getOrigin: () => { left: number; top: number; scrollTop: number };
}

/** Minimal item shape required for grid drag sessions. */
export interface GridDragItem {
  path: string;
  is_folder?: boolean;
}

/** Snapshot of an active pointer drag over the card grid. */
export interface ActiveGridDrag {
  sourcePath: string;
  isFolder: boolean;
  movingCount: number;
  currentX: number;
  currentY: number;
  offsetX: number;
  offsetY: number;
  magneticX: number;
  magneticY: number;
  width: number;
  height: number;
  dropTargetPath: string | null;
  liveOrder: string[];
}

/** Mutable drag session state before and during an active pointer drag. */
export interface PendingDragSession
  extends Omit<ActiveGridDrag, "currentX" | "currentY" | "magneticX" | "magneticY"> {
  startX: number;
  startY: number;
  startOrder: string[];
  active: boolean;
  cards: readonly GridCardSnapshot[];
  movingPaths: string[];
}
