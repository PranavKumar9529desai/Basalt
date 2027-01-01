import type { LeafMode } from "@workspace/utils";
import type { DocumentKind, ViewServices } from "@workspace/app-api";
import type { FrontmatterModel, SubpathResolver } from "@workspace/editor/types";
import type {
  LinkHoverTarget,
  LinkTargetKind,
  QueryResult,
  TaskQuery,
} from "@workspace/editor";

export type SearchSortOrder =
  | "relevance"
  | "name-asc"
  | "name-desc"
  | "matches-desc"
  | "matches-asc";

export type ViewRegistryLike = NonNullable<ViewServices["views"]>;

export interface Highlight {
  start: number;
  end: number;
}

/** One line of context shown around a match in the preview pane. */
interface ContextLine {
  lineNumber: number;
  text: string;
}

export type SearchAnchor =
  | { kind: "title" }
  | { kind: "property"; key: string }
  | { kind: "line"; line: number }
  | { kind: "page"; page: number; line: number }
  | { kind: "node"; id: string }
  | { kind: "edge"; id: string }
  | { kind: "element"; id: string }
  | { kind: "card"; id: string }
  | { kind: "lane"; id: string }
  | { kind: "custom"; leaf: string; id: string };

/** A single line that contains one or more query-term matches. */
export interface LineMatch {
  lineNumber: number;
  text: string;
  highlights: Highlight[];
  contextBefore: ContextLine[];
  contextAfter: ContextLine[];
  /** Enclosing section heading if present. */
  heading?: string;
  /** Typed, leaf-native address of this hit (ADR-0127). */
  anchor?: SearchAnchor;
}

/** One file with at least one matching line (LazyVim-style grep grouping). */
export interface FileMatch {
  path: string;
  title: string;
  leafKind: DocumentKind | null;
  score: number;
  matches: LineMatch[];
}
/** Top-level result of `search_content`. */
export interface SearchContentResult {
  /** Total number of matching files in the index. */
  totalHits: number;
  /** Files returned for display, in relevance order. */
  files: FileMatch[];
}

/** Query-time flags from the search bar toggles. All default off. */
export interface SearchOptions {
  wholeWord?: boolean;
  caseSensitive?: boolean;
  regex?: boolean;
}

/** One result from `search_files` (nucleo fuzzy file switcher). */
export interface FileResult {
  path: string;
  title: string;
  score: number;
  /** Optimal match positions as UTF-8 byte offsets into `indicesBasis`. */
  indices: number[];
  /** Parent folder from the suggester, empty at the vault root. */
  folder?: string;
  /** Which string `indices` point into. */
  indicesBasis?: "title" | "path";
  /** Content-classified leaf kind from the suggester; null/absent for assets. */
  leafKind?: DocumentKind | null;
}

/**
 * Change-batch slice the search freshness path reads. Structurally
 * compatible with the hub's `VaultChangeBatchView`: `paths` is the derived
 * path set ingress attaches, `changes` is the wire fallback.
 */
export interface SearchChangeBatch {
  generation?: number;
  truncated: boolean;
  needsTreeRefresh?: boolean;
  needsLinkRefresh?: boolean;
  paths?: Iterable<string>;
  changes?: ReadonlyArray<{ path: string }>;
}

/**
 * Structural slice of `app.events` the search surfaces subscribe to.
 * Declared here because features may not import `shared/`; the shell
 * supplies the real hub events.
 */
export interface SearchEventsLike {
  on(
    topic: "vault:changed",
    listener: (batch: SearchChangeBatch) => void,
  ): () => void;
  on(
    topic: "vault:external-changed",
    listener: (batch: SearchChangeBatch) => void,
  ): () => void;
  on(
    topic: "vault:structure-changed",
    listener: (batch: SearchChangeBatch) => void,
  ): () => void;
  on(
    topic: "vault:links-changed",
    listener: (batch: SearchChangeBatch) => void,
  ): () => void;
  on(
    topic: "vault:revalidated",
    listener: (payload: unknown) => void,
  ): () => void;
  on(
    topic: "vault:indexing-complete",
    listener: (payload: unknown) => void,
  ): () => void;
}

/** Structural slice of the App hub the search surfaces subscribe to. */
export interface SearchAppLike {
  events: SearchEventsLike;
  search?: import("./lib/searchController").SearchController;
}

/** How a quick-switcher confirmation opens: current leaf, tab, or split. */
export interface QuickSwitcherOpenOptions {
  mode?: LeafMode;
}
/**
 * Dependencies the read-only search preview needs to render with full
 * reading-mode parity (ADR-022). Same dependency set the editor's reading mode
 * injects into `readingExtensions()` — frontmatter Properties panel, DQL block
 * execution, embed media resolution, and clickable links.
 *
 * Populated by the shell where `parseFrontmatter` (editor), `resolveAsset`
 * (leaf services), and `openNote`/`findLinkTarget` (app context) coexist. The shell
 * imports this type across the layer boundary (types-only), while the feature
 * never imports an upward layer.
 */
export interface PreviewDeps {
  /** Parse YAML frontmatter into a typed model (the WASM-backed parser). */
  parseFrontmatter: (text: string) => FrontmatterModel | null;
  /** Execute a DQL query for ```dql blocks. */
  runQuery: (dql: string) => Promise<QueryResult>;
  /** Execute a task query for ```tasks blocks (renders rows in preview/PDF). */
  runTasksQuery: (query: TaskQuery) => Promise<QueryResult>;
  /** Resolve an embed target (`![[file]]`) to a loadable asset URL, or null.
   *  `sourcePath` scopes relative/root targets to the note they were written in. */
  resolveAsset: (target: string, sourcePath?: string) => string | null;
  /** Classify a wikilink target (note vs folder link) for its decoration. */
  resolveLinkTargetKind?: (
    target: string,
    sourcePath?: string,
  ) => LinkTargetKind;
  /** Render a saved drawing to SVG for `![[drawing]]` embeds, or null. */
  getDrawingSvg?: (
    path: string,
    sourcePath?: string,
  ) => Promise<string | null>;
  onOpenLink: (name: string, sourcePath?: string) => void;
  /** Open an external http(s) link in the system browser (host `host_open_url`). */
  openExternalLink: (url: string) => void;
  /** Whether Mermaid diagrams are trusted in the active vault. */
  isMermaidTrusted?: () => boolean;
  /** Persist Mermaid trust for the active vault. */
  trustMermaidVault?: () => void;
  /** Note this preview renders: scopes relative link resolution and seeds the
   *  note-embed ancestor set. The search preview knows the hit path. */
  sourcePath?: () => string | null;
  /** Source-aware link identity lookup, for note embeds and link kinds. */
  findLinkTarget?: (
    target: string,
    sourcePath?: string,
  ) => { path: string; type?: "note" | "folder" } | undefined;
  /** Canonical note text for embeds: live editor buffers first, then disk. */
  readNoteText?: (path: string) => Promise<string | null>;
  /** Canonical subpath recognizer (ADR-0145) for embed section slicing. */
  resolveSubpath?: SubpathResolver;
  /** Open a link from inside an embedded note, resolving against that note. */
  openLinkFrom?: (
    target: string,
    sourcePath: string,
    options?: { mode?: LeafMode; subpath?: string },
  ) => void;
  /** Open a note at a subpath in edit mode (embed open-to-edit action). */
  openLinkToEdit?: (
    target: string,
    options?: { mode?: LeafMode; subpath?: string },
  ) => void;
  /** Tag pill click from inside an embedded note. */
  onOpenTag?: (tag: string) => void;
  /** Normal hover-preview callbacks for links inside an embedded note. */
  onHoverLink?: (hover: LinkHoverTarget) => void;
  onHoverLeave?: (anchorEl: HTMLElement) => void;
  onDismissHover?: () => void;
}
