import type { Extension } from "@codemirror/state";
import type { EditorCapabilities } from "./capabilities";
import type {
  ComposerCloseReason,
  ComposerResolve,
  ComposerStepRequest,
} from "./composer/types";
import type { RunQueryFn } from "./block-widgets/dql-types";
export type { RunQueryFn } from "./block-widgets/dql-types";
import type { OpenLinkFn } from "./block-widgets/query-types";
export type { OpenLinkFn } from "./block-widgets/query-types";
import type {
  RunTasksQueryFn,
  TaskRowActionFn,
} from "./block-widgets/task-query-widget";
export type {
  RunTasksQueryFn,
  TaskRowActionFn,
} from "./block-widgets/task-query-widget";
import type { DocumentItemScanner, RailConfig } from "./rail/types";
export type {
  DocumentItem,
  DocumentItemScan,
  DocumentItemScanner,
  RailConfig,
} from "./rail/types";
import type { LinkHoverTarget } from "./syntax/link-hover-plugin";
export type { LinkHoverTarget };
import type {
  LinkTargetKind,
  OpenImageLightboxFn,
  SpellcheckLookup,
} from "./facets";
export type {
  LinkTargetKind,
  OpenImageLightboxFn,
  SpellcheckLookup,
} from "./facets";
export type LinkSuggestionKind = "note" | "folder" | "asset";

/** One row from the vault suggest index, carried through the host fetch seam. */
export interface LinkSuggestion {
  name: string;
  path: string;
  type?: LinkSuggestionKind;
  /** Canonical display title from the suggest index (Obsidian basename without
   *  a final `.md` for notes, full name for folders/assets). */
  title?: string;
  /** Canonical `[[...]]` insertion text from the Rust suggest index; written
   *  verbatim so link spelling has one owner. */
  linkTarget?: string;
  /** Parent folder, empty at the vault root. */
  folder?: string;
  /** Another candidate shares this title, so the bare title is ambiguous. */
  ambiguous?: boolean;
  leafKind?: string | null;
  backlinks?: number;
  /** UTF-8 byte offsets of matched characters into `indicesBasis`. */
  indices?: readonly number[];
  indicesBasis?: "title" | "path";
}

export type FetchLinksFn = (query: string) => Promise<LinkSuggestion[]>;
export type FetchTagsFn = (query: string) => Promise<string[]>;

/**
 * The frontmatter model mirrors `basalt_types::frontmatter` (camelCase on
 * the wire). The parser is injected via `EditorConfig.parseFrontmatter`
 * back into this package so `packages/editor` stays pure; span fields are
 * UTF-16 CodeMirror offsets.
 */

/**
 * Internally-tagged serde value enum, unified with the DQL cell type
 * (ADR-023 Phase 2): `{ type: "text", value }`, `{ type: "list", items }`,
 * `{ type: "null" }`, …
 */
export type FrontmatterValue =
  | { type: "text"; value: string }
  | { type: "number"; value: number }
  | { type: "date"; value: string }
  | { type: "datetime"; value: string }
  | { type: "checkbox"; value: boolean }
  | { type: "link"; name: string; path: string }
  | { type: "list"; items: FrontmatterValue[] }
  | { type: "null" };

export type FrontmatterDiagnosticKind =
  | "invalidYaml"
  | "malformedValue"
  | "typeMismatch";

export interface FrontmatterDiagnostic {
  kind: FrontmatterDiagnosticKind;
  message: string;
  span: { start: number; end: number };
}

export interface FrontmatterEntry {
  key: string;
  value: FrontmatterValue;
  keySpan: { start: number; end: number };
  valueSpan: { start: number; end: number };
}

export interface FrontmatterModel {
  entries: FrontmatterEntry[];
  diagnostics: FrontmatterDiagnostic[];
  blockSpan: { start: number; end: number } | null;
}

export type ParseFrontmatterFn = (text: string) => FrontmatterModel | null;
/** Callback the inline frontmatter widget uses to mutate a property. Supplied by
 * the feature layer (which owns the surgical span edits — ADR-015 rule 4);
 * the editor package stays pure (ADR-015 rule 2). It receives the kernel's
 * capability bundle rather than the `EditorView`, so the view never escapes
 * the editor package (ADR-099 §2). `newKey` renames an existing key. */
export type FrontmatterEditFn = (
  capabilities: EditorCapabilities,
  key: string,
  value?: FrontmatterValue,
  newKey?: string,
) => void;
export interface FrontmatterFetch {
  onFetchTags?: FetchTagsFn;
  onFetchLinks?: FetchLinksFn;
}

/**
 * Save a pasted/dropped image into the vault. The feature layer owns the IPC
 * call; this package stays pure. Returns the vault-relative path of the saved
 * file (e.g. `"_attachments/image.png"`) or `null` to cancel the insert.
 */
export type OnPasteImageFn = (
  data: Uint8Array,
  filename: string,
) => Promise<string | null>;

/**
 * Convert pasted HTML into Markdown insert text. The feature layer owns the
 * conversion (and any "paste mode" setting); this package stays pure.
 * Returns `null` to keep the plain text already inserted.
 *
 * `sourceUrl` is the page a browser copy came from (the host reads the raw OS
 * flavour) and `plain` is the flavour already inserted, so the converter can
 * fall back to it instead of returning an empty insert.
 */
export type OnPasteHtmlFn = (
  html: string,
  sourceUrl: string | null,
  plain: string,
  /**
   * `Transaction.time` of the provisional insert. Work that lands seconds later
   * (image materialization) stamps its change with this value so the whole paste
   * stays one undo step.
   */
  at: number,
) => Promise<string | null>;

/** The text a rich paste actually inserted, and where. A late upgrade (image
 *  materialization) uses it to rewrite only the pasted span instead of every
 *  identical URL in the note. */
export type OnPasteLandedFn = (
  span: { from: number; to: number },
  text: string,
) => void;

/** The two insertion flavors a rich paste offers (VS Code PostEditWidget). */
export type PasteRichChoice = "keep-formatting" | "plain-text";

export interface AmbiguousPasteOption {
  id: PasteRichChoice;
  label: string;
}

/** What the extension hands the host when a paste is ambiguous. `anchor` is
 *  the page coordinate where the chooser should appear (paste point). */
export interface AmbiguousPasteRequest {
  options: AmbiguousPasteOption[];
  defaultId: PasteRichChoice;
  anchor: { x: number; y: number };
}

/** Resolve a Paste-As choice; `null` keeps the applied default. */
export type AmbiguousPasteResolver = (choice: PasteRichChoice | null) => void;

/**
 * Save an external file (pasted from the OS file manager as a `file://` uri
 * in the clipboard's uri-list) into the vault. The feature layer owns the IPC;
 * this package stays pure. Returns the full insert text (`![[rel]]`, `[[rel]]`,
 * or markdown link) or `null` to cancel.
 */
export type OnPasteFileFn = (
  uri: string,
  filename: string,
) => Promise<string | null>;

/**
 * Format a pasted URL when there is a non-empty selection — the Obsidian
 * "smart paste": pasting a URL over selected text wraps it as a link.
 * Returns the replacement text or `null` to use default plain-text paste.
 * Pure (no IPC) — the feature layer injects the resolved link-format setting.
 */
export type UrlLinkFormatterFn = (
  url: string,
  selectionText: string,
) => string | null;

/** Open an external (http/https) URL in the system browser. Injected by the
 * feature layer (`openUrl` host command); `packages/editor` stays pure — links are
 * never opened with `window.open`, which behaves wrongly inside a WebView
 * (no default browser routing, loses `noreferrer` guarantees per platform). */
export type OpenExternalLinkFn = (url: string) => void;

/** Result of the explicit "save this remote image" gesture.
 *
 *  `host-not-allowed` is the guarded fetch refusing a host off the allowlist;
 *  `fetch-failed` is an allowlisted host whose download did not produce bytes
 *  (timeout, 404, oversized body). The chip says which, because "not allowed"
 *  and "try again" are different answers to the user.
 */
export type RemoteImageSaveOutcome =
  | { path: string }
  | { error: "host-not-allowed" | "fetch-failed" };

export type MaterializeRemoteImageFn = (
  url: string,
  alt: string,
) => Promise<RemoteImageSaveOutcome>;

export interface EditorConfig {
  onFetchLinks?: FetchLinksFn;
  onFetchTags?: FetchTagsFn;
  onOpenLink?: OpenLinkFn;
  /** Native DOM-delegated link hover: called when pointer rests over a link. */
  onHoverLink?: (hover: LinkHoverTarget) => void;
  /** Called when pointer leaves a link. */
  onHoverLeave?: (anchorEl: HTMLElement) => void;
  /** Called when hover preview should be dismissed (e.g. document scrolled or edited). */
  onDismissHover?: () => void;
  /** Headings/blocks of a note, for `[[Note#…]]` completion. Empty target =
   *  the current note. */
  onFetchNoteOutline?: (
    target: string,
  ) => Promise<import("./preview/outline").NoteOutline>;
  /** Called when a `#tag` pill is clicked — the feature layer opens search
   *  prefilled with `tag:<tag>`. */
  onOpenTag?: (tag: string) => void;
  /** Open an external http(s) link in the system browser (warehouse of the
   * reading-mode link handler). Default: links are not opened (no-op). */
  openExternalLink?: OpenExternalLinkFn;
  /** Synchronous spellcheck lookup injected by the host (Electron `webFrame`). */
  spellcheckLookup?: SpellcheckLookup;
  /** Save a pasted image and return its vault-relative path for `![[…]]`. */
  onPasteImage?: OnPasteImageFn;
  /** Open the host file picker for the Image insert entry; resolves with the
   *  chosen file's bytes, or `null` when cancelled. The feature layer owns
   *  the picker UI; bytes are saved back through `onPasteImage`. */
  pickImage?: () => Promise<{ data: Uint8Array; filename: string } | null>;
  /** Convert pasted HTML to Markdown insert text (rich paste pipeline). */
  onPasteHtml?: OnPasteHtmlFn;
  /** Fires when the rich paste's text has landed (`text` at `span`), so a
   *  detached upgrade can scope its rewrite to the pasted block. */
  onPasteLanded?: OnPasteLandedFn;
  /** Save an external file pasted from the OS into the vault; returns insert text. */
  onPasteFile?: OnPasteFileFn;
  /**
   * Obsidian-style smart paste: wraps a pasted URL around the current
   * selection as a link. Injected per the `newLinkFormat` + `pasteUrlAsLink`
   * settings; `null` declines (plain text paste).
   */
  urlLinkFormatter?: UrlLinkFormatterFn;
  /** Current Files & Links paste mode — the extension's default when a rich
   *  paste is ambiguous (VS Code PostEditWidget-style Paste As picker). */
  getPasteMode?: () => "smart" | "keep-formatting" | "plain-text";
  /** Inline Paste-As chooser for ambiguous rich pastes. The default choice
   *  applies immediately; the host shows a small floating menu near
   *  `request.anchor` and calls `resolve` (with the picked alternative, or
   *  `null` to keep the default). */
  onAmbiguousPaste?: (
    request: AmbiguousPasteRequest,
    resolve: AmbiguousPasteResolver,
  ) => void;
  /** Composer overlay handoff (ADR-099 §1): a step whose query is not text
   *  (calendar, priority, recurrence). The host renders it at the anchor and
   *  calls `resolve` with the picked value, or `null` to cancel. Steps that
   *  are still text stay in the autocomplete surface. */
  onComposerStep?: (
    request: ComposerStepRequest,
    resolve: ComposerResolve,
  ) => void;
  /** The session ended; unmount the overlay. Fires once per session. */
  onComposerClose?: (sessionId: number, reason: ComposerCloseReason) => void;
  themeExtensions?: Extension[];
  includeDefaultTheme?: boolean;
  /** Host-provided editor settings (tab size, auto-pair, line numbers,
   *  readable width). Injected through `ViewServices`; never imported from
   *  the settings feature. */
  settings?: Partial<import("./editor-settings").EditorSettings>;
  /**
   * Parse a document's YAML frontmatter into a typed, span-annotated model.
   * Injected (not imported) so `packages/editor` stays pure. The feature
   * layer supplies a Rust/WASM-backed implementation (ADR-015 rule 2).
   */
  parseFrontmatter?: ParseFrontmatterFn;
  /**
   * Edit a frontmatter property (value set/insert, key rename, or removal when
   * `value` is undefined) on the given editor view. Injected so
   * `packages/editor` stays pure; the feature layer routes it to a surgical
   * span edit (ADR-015 rule 4).
   */
  editFrontmatter?: FrontmatterEditFn;
  /** Initial collapsed state of the reading-mode Properties block. */
  isFrontmatterCollapsed?: () => boolean;
  /** Persist a Properties block toggle. The widget updates its own DOM first. */
  setFrontmatterCollapsed?: (collapsed: boolean) => void;
  /** Whether Mermaid diagrams are trusted in the active vault. */
  isMermaidTrusted?: () => boolean;
  /** Persist Mermaid trust for the active vault. */
  trustMermaidVault?: () => void;
  /**
   * Execute a DQL query against the vault and return its result. Injected
   * so `packages/editor` stays pure; the feature layer routes it to the
   * `run_query` IPC command (basalt-tables engine).
   */
  runQuery?: RunQueryFn;
  /**
   * Execute a TASK query against the vault (`get_tasks` IPC). Injected
   * so `packages/editor` stays pure — the feature layer owns the IPC call.
   * Unlike `runQuery` (DQL text), this takes a structured TaskQuery.
   */
  runTasksQuery?: RunTasksQueryFn;
  /** Toggle a ```` ```tasks ```` row's checkbox at (path, line). */
  onToggleTask?: TaskRowActionFn;
  /** Open the task-edit modal for a ```` ```tasks ```` row at (path, line). */
  onEditTask?: TaskRowActionFn;
  /**
   * Resolve an embed target (`![[file]]`) to a loadable asset URL (e.g. via
   * `convertFileSrc`). Return `null` when the target is not a
   * resolvable file. `sourcePath` is the note the link was written in, when
   * known: relative (`./`, `../`) and vault-root (`/`) targets scope to it.
   * Injected so `packages/editor` stays pure.
   */
  resolveAsset?: (target: string, sourcePath?: string) => string | null;
  /**
   * Save a remote image (`![](https://…)`) into the vault when the user asks
   * for it from the embed chip. Injected so `packages/editor` stays pure and
   * synchronous rendering never reaches the network.
   */
  materializeRemoteImage?: MaterializeRemoteImageFn;
  /**
   * Classify a wikilink target as a note, a folder, or unknown. Folder links
   * (`[[docs/]]`) get their own styling; injected by the feature layer from
   * the vault's link-identity table so `packages/editor` never infers a kind
   * from the spelled target.
   */
  resolveLinkTargetKind?: (
    target: string,
    sourcePath?: string,
  ) => LinkTargetKind;
  /**
   * Render a saved drawing file to an SVG string for `![[drawing]]` embeds.
   * Returns null when the drawing can't load — the embed falls back to the
   * link chip. `sourcePath` scopes relative/root targets. Injected so
   * `packages/editor` stays pure.
   */
  getDrawingSvg?: (
    path: string,
    sourcePath?: string,
  ) => Promise<string | null>;
  /**
   * True while the vault is still being indexed. Data-backed block widgets
   * hold their last result (and report loading) instead of querying a
   * partially hydrated index, whose partial rows are indistinguishable from
   * truth (ADR-038). Injected so `packages/editor` never reads app state.
   */
  isIndexing?: () => boolean;
  /**
   * Open the image lightbox overlay for viewing/zooming embedded images.
   */
  openImageLightbox?: OpenImageLightboxFn;
  /**
   * Called when the cursor enters/leaves a markdown table or moves within one.
   * Used by the table controls sidebar to enable/disable buttons.
   */
  onTableCursorChange?: (
    state: { inTable: boolean; row: number; col: number } | null,
  ) => void;
  /** The note this surface edits: scopes relative link resolution and seeds
   *  the note-embed ancestor set. */
  sourcePath?: () => string | null;
  /** Resolve a link target to its vault entry (note or folder) with indexed
   *  leaf kind when available, scoped to the source note when given. Backed by
   *  the same tree index as `resolveLinkTargetKind`. */
  findLinkTarget?: (
    target: string,
    sourcePath?: string,
  ) =>
    | {
        path: string;
        type?: "note" | "folder";
        leafKind?: string | null;
      }
    | undefined;
  /** Read a note's canonical text for note embeds: live editor buffers first,
   *  then disk. `null` when the note cannot be read. */
  readNoteText?: (path: string) => Promise<string | null>;
  /** Canonical subpath recognizer (ADR-0145) for embed section slicing. */
  resolveSubpath?: SubpathResolver;
  /** Open a link from inside an embedded note, resolving relative targets and
   *  creating unresolved ones against that note instead of the host. */
  openLinkFrom?: (
    target: string,
    sourcePath: string,
    options?: Parameters<OpenLinkFn>[1],
  ) => void;
  /** Open a note at a subpath in edit mode (note-embed open-to-edit action). */
  openLinkToEdit?: (
    target: string,
    options?: Parameters<OpenLinkFn>[1],
  ) => void;
  /** Provider-driven margin outline rail configuration for this editor. */
  rail?: RailConfig;
}

/** What a wikilink subpath selected in the target note (ADR-0145). */
export type SubpathKind = "heading" | "block" | "footnote";

/**
 * Canonical subpath resolution result. Offsets are UTF-16 code units
 * (CodeMirror positions); `text` is the rendered section with block markers
 * excluded and list blocks de-indented.
 */
export interface SubpathResolution {
  kind: SubpathKind;
  from: number;
  to: number;
  label: string;
  dedent: number;
  marker: readonly [number, number] | null;
  text: string;
}

/** Host-injected canonical recognizer (`basalt_parser::subpath` over WASM). */
export type SubpathResolver = (
  text: string,
  subpath: string,
) => SubpathResolution | null;

/** One heading in a scanned note outline. */
export interface OutlineHeading {
  text: string;
  level: number;
  line: number;
}

/** Canonical outline scan result. */
export interface ScannedNoteOutline {
  headings: OutlineHeading[];
  blocks: string[];
}

/** Host-injected canonical outline scanner. */
export type NoteOutlineScanner = (text: string) => ScannedNoteOutline;

/**
 * Raw C-ABI surface of the editor WASM artifact for the subpath recognizer
 * (ADR-0145). The host owns loading the artifact; `createSubpathRecognizer`
 * owns marshalling, so the two sides share one rule set.
 */
export interface SubpathWasmExports {
  fm_alloc(capacity: number): number;
  fm_ptr(): number;
  fm_len(): number;
  wl_alloc_selector(capacity: number): number;
  wl_resolve(
    inputOffset: number,
    inputLen: number,
    selectorOffset: number,
    selectorLen: number,
  ): number;
  wl_outline(inputOffset: number, inputLen: number): number;
  wl_document_items(inputOffset: number, inputLen: number): number;
  wl_heading_link(inputOffset: number, inputLen: number): number;
  wl_link_lookup(
    inputOffset: number,
    inputLen: number,
    sourceOffset: number,
    sourceLen: number,
  ): number;
  wl_compare_candidates(
    inputOffset: number,
    inputLen: number,
    selectorOffset: number,
    selectorLen: number,
  ): number;
  memory: WebAssembly.Memory;
}

/** The canonical operations the renderer needs from the recognizer. */
export interface CanonicalSubpathRecognizer {
  resolve: SubpathResolver;
  scanOutline: NoteOutlineScanner;
  scanDocumentItems: DocumentItemScanner;
  headingLinkText: (raw: string) => string | null;
}
