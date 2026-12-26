import type { LeafMode, PathMove } from "@workspace/utils/pure";

export type { LeafMode, PathMove };

export type DocumentKind =
  | "markdown"
  | "drawing"
  | "canvas"
  | "kanban"
  | "calendar";

export type ContentKind = "text" | "binary";

export interface EntryFacts {
  document: DocumentKind | null;
  content: ContentKind;
}

export type AssociationMap = Record<string, string>;

export type Route =
  | { kind: "view"; type: string }
  | { kind: "system" };

export type PreviewVariant = "full" | "compact";
export type PreviewFit = "contain" | "cover" | "page" | "fill";
export type PreviewAlign = "center" | "top";
export type PreviewPadding = "none" | "compact" | "comfortable";

export interface PreviewSize {
  width: number;
  height: number;
}

export interface PreviewRenderProps {
  path: string;
  variant?: PreviewVariant;
  align?: PreviewAlign;
  version?: string;
  query?: string;
  matchLine?: number;
  matchText?: string;
  rawContent?: string;
}

export interface ViewTabInfo {
  id: string;
  path: string;
  title: string;
  viewType?: string;
  viewMode?: "edit" | "reading";
  line?: number;
  subpath?: string;
  historyIndex?: number;
  docEpoch?: number;
  focusOnOpen?: boolean;
  renameOnOpen?: boolean;
  isDeferred?: boolean;
  viewState?: unknown;
}

export interface ViewHistoryEntry {
  viewType: string;
  path?: string;
  title?: string;
  viewMode?: "edit" | "reading";
  viewState?: unknown;
}

export interface ViewHistorySnapshot {
  entries: ViewHistoryEntry[];
  index: number;
}

export interface ViewLeafHistory {
  canGoBack(): boolean;
  canGoForward(): boolean;
  goBack(): boolean;
  goForward(): boolean;
  goToHistory(index: number): boolean;
  getHistorySnapshot(): ViewHistorySnapshot;
  getTitle(): string;
}

export interface ViewLeafVisibility {
  isVisible(): boolean;
  onDidChangeVisibility?: (
    listener: () => void,
  ) => { dispose(): void } | (() => void);
  onDidBecomeVisible?: (
    listener: () => void,
  ) => { dispose(): void } | (() => void);
  onDidBecomeHidden?: (
    listener: () => void,
  ) => { dispose(): void } | (() => void);
}

export interface ViewProps {
  tab: ViewTabInfo;
  leafId: string;
  paneId?: string;
  pane?: { id: string } | null;
  leaf?: ViewLeafHistory & Partial<ViewLeafVisibility>;
}

export type RenameResult =
  | { ok: true; path: string }
  | { ok: false; error: string };

export type PastedImageData = {
  kind: "encoded";
  mime: string;
  data: Uint8Array;
};

export interface FileChangeItem {
  path: string;
  oldPath?: string;
  kind: "created" | "modified" | "deleted";
  needsTreeRefresh: boolean;
}

export interface FileChangeBatch {
  paths: Set<string>;
  changes: FileChangeItem[];
  needsTreeRefresh: boolean;
  truncated?: boolean;
}

export interface ViewLinkTarget {
  type: "note" | "folder";
  path: string;
  name: string;
  /** Indexed document leaf kind for files (drawing, markdown, ...); absent
   *  until indexed metadata supplies it. */
  leafKind?: DocumentKind;
}

export type PasteMediaFetchMode = "all" | "ai-only" | "off";

export function normalizePasteMediaFetch(value: unknown): PasteMediaFetchMode {
  if (value === false || value === "off") return "off";
  if (value === "ai-only") return "ai-only";
  return "all";
}

export interface PastePolicy {
  defaultPasteMode: "smart" | "keep-formatting" | "plain-text";
  pastedUrlMode: "smart" | "always" | "never";
  pasteMediaFetch: PasteMediaFetchMode;
  pasteShowProvenance: boolean;
}

export interface OpenNoteOptions {
  line?: number;
  subpath?: string;
  mode?: LeafMode;
  viewMode?: "edit" | "reading";
  renameOnOpen?: boolean;
  sourceTabId?: string;
}

export interface CreateNoteFromQueryOptions {
  sourcePath?: string;
  subpath?: string;
  mode?: LeafMode;
  notice?: (message: string) => void;
}

export type DomainPathMove = PathMove;
