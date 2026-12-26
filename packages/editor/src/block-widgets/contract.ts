/**
 * Block-widget contracts: what a contributor may implement and what the
 * kernel guarantees them. No behaviour lives here.
 */
import { Facet, type EditorState, type Extension } from "@codemirror/state";
import type { LeafMode } from "@workspace/utils/pure";
import type {
  FrontmatterEditFn,
  FrontmatterFetch,
  LinkHoverTarget,
  OpenLinkFn,
  ParseFrontmatterFn,
  SubpathResolver,
} from "../types";
import type { LinkTargetKind } from "../facets";
import type { EditSessionKind } from "../preview/edit-session";
import type { TaskQuery } from "./task-query-types";
import type { QueryResult } from "./query-types";

/** What a spec may inspect before claiming a node. Deliberately narrow: no
 *  state, no document, no host — claims must be cheap and pure. */
export interface BlockProbe {
  /** Syntax node name, e.g. `"FencedCode"`. */
  readonly node: string;
  /** Fence language tag; for a wikilink, the target (prefixed with `!` when
   *  the link is an embed); for a blockquote, its first line. */
  readonly info: string;
  /** Characters inside the block, excluding fence lines. */
  readonly bodyLength: number;
  /** Raw-source mode is active for this block (table/embed toggle). */
  readonly raw: boolean;
}

/** The source slice handed to `span`/`fetch`/`mount`/`height`. */
export interface BlockSource {
  /** Full node text, fences included, with container markers intact. */
  readonly text: string;
  /** `text` with the container prefix removed from continuation lines — what
   *  every widget parses. Inside a blockquote a continuation line carries
   *  `> `; a table, fence body, query, or LaTeX source must not. */
  readonly content: string;
  /** Continuation prefix (`"> "`, list indentation) re-applied by `write`. */
  readonly prefix: string;
  /** Projected content without the fence lines. */
  readonly body: string;
  readonly info: string;
  readonly from: number;
  readonly to: number;
  readonly mode: "live" | "reading" | "document";
  readonly raw: boolean;
  /** This mount is the beside-source preview emitted while the caret reveals
   *  the raw block (`previewWhileEditing`), not the collapsed render. Specs use
   *  it to drop chrome that only makes sense when the source is hidden. */
  readonly revealed: boolean;
  /** Re-apply `prefix` line by line to `content`, producing the replacement
   *  for the raw span `from`..`to` (the first line stays bare). Widgets that
   *  serialize their parsed content must write through this, never insert the
   *  projected text into the document directly. */
  write(content: string): string;
}

export type DataState<T> =
  | { readonly status: "idle" }
  | { readonly status: "loading"; readonly previous?: T }
  | { readonly status: "ready"; readonly value: T }
  | {
      readonly status: "error";
      readonly error: unknown;
      readonly previous?: T;
    };

/** One deduplicated async load. `key` is the identity: two mounted widgets
 *  with the same key share one in-flight request. */
export interface DataRequest<T> {
  readonly key: string;
  load(signal: AbortSignal): Promise<T>;
}

export interface Mounted<T> {
  /** The widget's content root. The kernel wraps it in the measured frame, so
   *  vertical rhythm here is inside a measured box; this is not the element
   *  CodeMirror measures. */
  readonly el: HTMLElement;
  update?(source: BlockSource, ui: BlockUi<T>): void;
}

/** Frontmatter UI dependencies: parse is sync (WASM), edit dispatches a
 *  surgical span edit, fetch feeds tag/alias autocomplete. */
export interface BlockFrontmatterHost {
  readonly parse?: ParseFrontmatterFn;
  readonly edit?: FrontmatterEditFn;
  readonly fetch?: FrontmatterFetch;
  readonly isCollapsed?: () => boolean;
  readonly setCollapsed?: (collapsed: boolean) => void;
}

/** Resolved link identity, as much as a block widget needs: where the target
 *  lives, whether it is a note or a folder, and its indexed leaf kind when
 *  available. */
export interface BlockLinkTarget {
  path: string;
  type?: "note" | "folder";
  /** Indexed document leaf kind (`drawing`, `markdown`, `kanban`, ...); absent
   *  until indexed metadata supplies it. */
  leafKind?: string | null;
}

/** Options carried by a link open from widget chrome. */
export interface BlockLinkOpenOptions {
  mode?: LeafMode;
  subpath?: string;
}

/** Recursion context for note embeds: the notes containing this surface,
 *  outermost first, and how many embeds deep it already is. */
export interface NoteEmbedContext {
  readonly ancestors: readonly string[];
  readonly depth: number;
}

/** The one capability bundle. Assembled once per editor from `EditorConfig`;
 *  specs reach it through `ui.host` and never read facets directly. */
export interface BlockHost {
  readonly frontmatter?: BlockFrontmatterHost;
  readonly runTasksQuery?: (query: TaskQuery) => Promise<QueryResult>;
  readonly runQuery?: (dql: string) => Promise<QueryResult>;
  readonly openLink?: OpenLinkFn;
  readonly onToggleTask?: (
    path: string,
    line: number,
  ) => void | Promise<unknown>;
  readonly onEditTask?: (path: string, line: number) => void | Promise<unknown>;
  readonly resolveAsset?: (target: string, sourcePath?: string) => string | null;
  readonly getDrawingSvg?: (
    path: string,
    sourcePath?: string,
  ) => Promise<string | null>;
  readonly linkTargetKind?: (
    target: string,
    sourcePath?: string,
  ) => LinkTargetKind;
  /** Note this surface is editing: scopes relative link resolution and seeds
   *  the note-embed ancestor set. */
  readonly sourcePath?: () => string | null;
  /** Source-aware link identity lookup (same tree index as `linkTargetKind`). */
  readonly findLinkTarget?: (
    target: string,
    sourcePath?: string,
  ) => BlockLinkTarget | undefined;
  /** Canonical note text for embeds: live editor buffers first, then disk.
   *  `null` when the note cannot be read. */
  readonly readNoteText?: (path: string) => Promise<string | null>;
  /** Canonical subpath recognizer (ADR-0145) for embed section slicing. */
  readonly resolveSubpath?: SubpathResolver;
  /** Open a link from inside an embedded note, resolving relative targets and
   *  creating unresolved ones against that note instead of the host. */
  readonly openLinkFrom?: (
    target: string,
    sourcePath: string,
    options?: BlockLinkOpenOptions,
  ) => void;
  /** Open a note at a subpath in edit mode (embed open-to-edit action). */
  readonly openLinkToEdit?: (
    target: string,
    options?: BlockLinkOpenOptions,
  ) => void;
  /** Tag pill click from inside an embedded note. */
  readonly openTag?: (tag: string) => void;
  /** External URL open from inside an embedded note. */
  readonly openExternalLink?: (url: string) => void;
  /** Normal hover-preview callbacks for links inside an embedded note. */
  readonly onHoverLink?: (hover: LinkHoverTarget) => void;
  readonly onHoverLeave?: (anchorEl: HTMLElement) => void;
  readonly onDismissHover?: () => void;
  /** Recursion guard context; absent on a top-level editor. */
  readonly noteEmbedContext?: NoteEmbedContext;
  readonly isIndexing?: () => boolean;
  readonly isMermaidTrusted?: () => boolean;
  readonly trustMermaidVault?: () => void;
}

export interface BlockUi<T> {
  readonly signal: AbortSignal;
  readonly state: DataState<T>;
  readonly host: BlockHost;
  /** Line containing the block-relative offset `pos` (0 = block start; may
   *  exceed the block to read the line after it). Positions are block-relative
   *  so a widget never holds an absolute offset that could go stale. */
  lineAt(pos: number): {
    from: number;
    to: number;
    number: number;
    text: string;
  };
  /** Replace a block-relative range. Rejected (false) unless
   *  `0 <= from <= to` and `to` ends at or before the end of the line
   *  following the block (the one-line lookahead a `<!-- TBLFM:` commit
   *  needs); `expect` is checked against that slice. */
  edit(change: {
    from: number;
    to: number;
    insert: string;
    expect?: string;
  }): boolean;
  /** Place the caret at a block-relative offset (default: just inside the
   *  block). Out-of-range offsets are rejected. */
  reveal(pos?: number): void;
  /** Enter an explicit `edit session` for this block/embed and select its
   *  editable interior (`contentSpan`, `head: from, anchor: to`), falling back
   *  to a caret inside the span when the spec declares no `contentSpan`. */
  openEditSession?(opts?: {
    selection?: { from: number; to: number } | { anchor: number; head: number };
    reservedHeight?: number | null;
    textRowHeight?: number;
  }): void;
  /** Open the media viewer for a target in this block (the image lightbox).
   *  `rect` is the on-screen box the viewer zooms from, when there is one. */
  openImage(target: string, rect?: DOMRect): void;
  /** Focus this `image embed` via parallel `object focus` state (ADR-0146):
   *  parks a collapsed caret at its edge and draws the subtle focus ring.
   *  Absent for non-image widgets. */
  select?(): void;
  /** True while this widget holds the editor's parallel `object focus`. */
  isSelected?(): boolean;
  /** Forward a contextmenu gesture to the editor menu. The kernel builds the
   *  menu state, so the spec holds no absolute offsets. */
  contextMenu?(event: MouseEvent, kind?: string): void;
  measure(): void;
  onDispose(fn: () => void): void;
}

export interface BlockWidgetSpec<T = unknown> {
  readonly id: string;
  /** Higher wins; ties keep registration order. */
  readonly precedence?: number;
  readonly claim: (probe: BlockProbe, host?: BlockHost) => boolean;
  readonly span?: (
    source: BlockSource,
    host?: BlockHost,
  ) => { from: number; to: number } | null;
  /** Return `null` when no data source exists here (capability not injected):
   *  the widget still mounts with `state: {status:"idle"}` so reading mode and
   *  export render the spec's unavailable presentation. */
  readonly fetch?: (
    source: BlockSource,
    host: BlockHost,
  ) => DataRequest<T> | null;
  /** Build the widget content. The kernel returns one measured frame around
   *  it, so the widget keeps its own layout and margins; geometry on the frame
   *  itself would desync clicks. See `packages/editor/README.md` → "Block
   *  widget geometry". */
  readonly mount: (source: BlockSource, ui: BlockUi<T>) => Mounted<T>;
  /** REQUIRED. `-1` = unknown (CM substitutes one line height). */
  readonly height: (source: BlockSource) => number;
  /** Explicit edit-session kind for this widget (defaults to `"block"`). */
  readonly editSessionKind?: EditSessionKind | ((source: BlockSource) => EditSessionKind);
  /** `"caret"` unfolds on a focused collapsed caret or edit session; `"explicit"`
   *  unfolds only during an edit session or search match. */
  readonly editTrigger?:
    | "caret"
    | "explicit"
    | ((source: BlockSource) => "caret" | "explicit");
  /** Force inline replacement (`block: false`) even when alone on a line. */
  readonly inlineOnly?: boolean | ((source: BlockSource) => boolean);
  /** Live mode only: while the caret reveals this block's raw source, mount
   *  the same widget on its own line directly below the block so the rendered
   *  output stays visible while the source is edited. The beside-source copy is
   *  a `BlockWidget` like the collapsed one; `BlockSource.revealed` tells
   *  `mount` it is the preview. A predicate declines the preview for a source
   *  that has nothing to render (e.g. an empty `$$ $$`). */
  readonly previewWhileEditing?: boolean | ((source: BlockSource) => boolean);
  /** The widget is block-level even when its raw span shares a line with
   *  surrounding text (note embeds, ADR-0144): the replacement is emitted as a
   *  block and the beside-source preview is placed on its own row below the
   *  line. Surrounding text stays before/after the block. */
  readonly blockLevel?: boolean;
  /** Vault paths whose content this widget displays. A path-only buffer
   *  invalidation refreshes only widgets naming a changed path, so one
   *  embed's edit does not re-run every mounted query in the view. */
  readonly affectedPaths?: (
    source: BlockSource,
    host: BlockHost,
  ) => readonly string[];
  /** The widget participates in the parallel `object focus` + image keyboard
   *  layer (`image embed`s and remote-image chips only, ADR-0146). */
  readonly selectable?: boolean | ((source: BlockSource) => boolean);
  /** Content range (delimiters, fences excluded) selected when the
   *  beside-source preview is clicked — the kernel maps the click to "select
   *  the source this preview renders". Absent/`null`: the click is not
   *  intercepted. */
  readonly contentSpan?: (
    source: BlockSource,
  ) => { from: number; to: number } | null;
  /** REQUIRED. `"own"` = the widget handles its DOM events (`ignoreEvent`
   *  true); `"editor"` = the editor does. */
  readonly events: "own" | "editor";
  readonly theme?: Extension;
}

/** A registered spec whose data type is erased. `any` is deliberate: `T` is
 *  existential at registration, so no single instantiation is correct
 *  (`T` appears contravariantly in `mount` and covariantly in `fetch`, so the
 *  interface is invariant and no concrete instantiation is a supertype of
 *  all specs). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- T is existential at registration; no single instantiation is a supertype of all specs
export type AnyBlockWidgetSpec = BlockWidgetSpec<any>;

/** Registered specs, arbitrated: precedence descending, then registration
 *  order. Computed once per state (the walk reads it once per build). */
export const blockWidgetSpecsFacet = Facet.define<
  AnyBlockWidgetSpec,
  readonly AnyBlockWidgetSpec[]
>({
  combine: (values) => {
    if (values.length < 2) return values;
    const order = values.map((spec, index) => ({ spec, index }));
    order.sort(
      (a, b) =>
        (b.spec.precedence ?? 0) - (a.spec.precedence ?? 0) ||
        a.index - b.index,
    );
    return order.map((entry) => entry.spec);
  },
});

/** A container (e.g. a callout) may claim a block widget for styling by
 *  returning shell classes. The kernel adds them, plus `.cm-block-shell`, to
 *  the measured frame — the same element, no extra wrapper — so the container
 *  owns background, border, and padding while the widget's own layout stays
 *  untouched. `null` means "no container": the frame carries no container
 *  classes. `to` is the span end, so a provider can tell whether the widget
 *  closes the container. */
export type BlockShellClassProvider = (
  state: EditorState,
  from: number,
  to: number,
) => string | null;

export const blockShellClassFacet = Facet.define<
  BlockShellClassProvider,
  BlockShellClassProvider | null
>({ combine: (values) => values[0] ?? null });

export const blockHostFacet = Facet.define<
  BlockHost | undefined,
  BlockHost | undefined
>({
  // Partial bundles are allowed: the frontmatter group contributes the
  // frontmatter deps, the block-widget group contributes the rest. Merged so
  // `ui.host` is one object regardless of which group supplied a capability.
  combine: (values) => {
    const defined = values.filter((value): value is BlockHost => !!value);
    if (defined.length === 0) return undefined;
    if (defined.length === 1) return defined[0];
    return Object.assign({}, ...defined);
  },
});
