import type { EditorView } from "@codemirror/view";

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

/** Semantic presentation role declared by a rail provider. */
export type RailRole = "heading";

export interface RailItem {
  readonly id: string;
  readonly kind: string;
  readonly role: RailRole;
  readonly label: string;
  readonly depth: number;
  readonly anchor?: RailAnchor | null;
  /** Optional custom activation; defaults to jumping to `anchor`. */
  readonly activate?: (view: EditorView) => void;
  readonly badge?: string;
}

export interface RailSection {
  readonly id: string;
  readonly label: string;
  readonly order?: number;
}

export interface RailProviderContext {
  readonly text: string;
  readonly items: readonly DocumentItem[];
}

export interface RailProvider {
  readonly id: string;
  readonly label?: string;
  readonly order?: number;
  readonly defaultVisible?: boolean;
  readonly section?: RailSection;
  readonly collect: (context: RailProviderContext) => readonly RailItem[];
}

export interface RailGroup {
  readonly id: string;
  readonly label: string | null;
  readonly items: readonly RailItem[];
}

export interface RailSnapshot {
  readonly groups: readonly RailGroup[];
  readonly activeItemId: string | null;
}

/** Geometry inputs for selecting the active rail item without rescanning. */
export interface RailActiveContext {
  /** Document line at the reading anchor (viewport top + rail anchor offset). */
  readonly anchorLine: number;
  /** First and last document lines visible in the viewport. */
  readonly visibleFrom: number;
  readonly visibleTo: number;
  /** True when the editor is scrollable and scrolled to its bottom. */
  readonly atBottom: boolean;
  /** Item activated from the rail; kept while it stays visible. */
  readonly pinnedItemId?: string | null;
}

export interface RailConfig {
  readonly providers: readonly RailProvider[];
  readonly scanDocumentItems: DocumentItemScanner;
  readonly debounceMs?: number;
}

export const EMPTY_RAIL_SNAPSHOT: RailSnapshot = {
  groups: [],
  activeItemId: null,
};
