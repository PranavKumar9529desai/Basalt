/** One item from the canonical document scan. */
export interface DocumentItem {
  readonly kind: "heading";
  /** Plain inline display label projected by the canonical scanner. */
  readonly label: string;
  readonly depth: number;
  /** 1-based source line. */
  readonly line: number;
}

/** Canonical document-item scan result. */
export interface DocumentItemScan {
  readonly items: readonly DocumentItem[];
}

/** Host-injected canonical document-item scanner. */
export type DocumentItemScanner = (text: string) => DocumentItemScan;

export interface RailAnchor {
  /** 1-based source line. */
  readonly line: number;
}

export interface RailItem {
  readonly id: string;
  readonly label: string;
  readonly depth: number;
  readonly anchor: RailAnchor;
}

export interface RailProviderContext {
  readonly items: readonly DocumentItem[];
}

export interface RailProvider {
  readonly id: string;
  readonly collect: (context: RailProviderContext) => readonly RailItem[];
}

export interface RailSnapshot {
  readonly items: readonly RailItem[];
  readonly activeItemId: string | null;
}

/** Geometry inputs for selecting the active rail item without rescanning. */
export interface RailActiveContext {
  /** Document line at the viewport top. */
  readonly anchorLine: number;
  /** First and last document lines visible in the viewport. */
  readonly visibleFrom: number;
  readonly visibleTo: number;
  /** True when the editor is scrollable and scrolled to its bottom. */
  readonly atBottom: boolean;
}

export interface RailConfig {
  readonly providers: readonly RailProvider[];
  readonly scanDocumentItems: DocumentItemScanner;
  readonly debounceMs?: number;
}

export const EMPTY_RAIL_SNAPSHOT: RailSnapshot = {
  items: [],
  activeItemId: null,
};
