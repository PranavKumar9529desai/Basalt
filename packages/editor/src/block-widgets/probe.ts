/**
 * Block-widget probing and arbitration: turn a syntax node into a
 * `BlockProbe`, let the first claiming spec consume it, and emit exactly one
 * replace decoration. Pure build-side code — no view, no lifecycle.
 */
import type { EditorState } from "@codemirror/state";
import type { SyntaxNodeRef } from "@lezer/common";
import type { DecorationCollector, DecorationContext } from "../preview/types";
import { previewBuildModeFacet, renderModeFacet } from "../preview/render-mode";
import { revealContextFor } from "../preview/mark-hiding";
import { isRevealed, type RevealRule } from "../preview/reveal-policy";
import {
  containerPrefixAt,
  projectText,
  writeText,
} from "../preview/container-prefix";
import { noteDocBytes, rebuildStats } from "../perf/rebuild-stats";
import { parseWikiLinkTarget } from "../syntax/wiki-target";
import { MARKDOWN_IMAGE_RE } from "../input/embed-utils";
import {
  type AnyBlockWidgetSpec,
  type BlockHost,
  type BlockProbe,
  type BlockSource,
  type DataRequest,
} from "./contract";
import { BlockWidget } from "./kernel";

export interface BlockWidgetNodeResult {
  /** A spec claimed the node (no other spec may see it). */
  claimed: boolean;
  /** A replace decoration was emitted. */
  widgeted: boolean;
}

/** A spec whose `claim` threw is skipped for this process; a broken claim
 *  would otherwise throw inside every transaction. */
const disabledSpecs = new WeakSet<AnyBlockWidgetSpec>();

const fenceLine = /^```+\s*([^\s`]*)/;

/** Fence tag of the opening line, lower-cased (specs compare lower-case). */
function fenceTag(lineText: string): string {
  const match = fenceLine.exec(lineText);
  return match ? match[1].toLowerCase() : "";
}

/** Probe `info`, derived from the opening line only for the hot node kinds. */
function infoFor(
  name: string,
  node: SyntaxNodeRef,
  firstLineText: string,
  doc: EditorState["doc"],
  embed: boolean,
): string {
  if (name === "WikiLink") {
    const text = doc.sliceString(node.from, node.to);
    noteDocBytes(text.length);
    const inner = text.replace(/^!?\[\[/, "").replace(/\]\]$/, "");
    // Same target extraction as the editor's link handling: drop the alias,
    // then the subpath. Empty when the target is a bare `[[#Heading]]`.
    const target = parseWikiLinkTarget(inner)?.path ?? "";
    return embed ? `!${target}` : target;
  }
  if (name === "Image") {
    // `![alt](url "title")` — the one markdown-image grammar, shared with
    // every other consumer (renderer, fields, size rewrite).
    const text = doc.sliceString(node.from, node.to);
    noteDocBytes(text.length);
    return text.match(MARKDOWN_IMAGE_RE)?.[2] ?? "";
  }
  if (name === "Blockquote") return firstLineText;
  return fenceTag(firstLineText);
}

/** Probe `bodyLength` without copying the body: it is the distance between
 *  the first and last newline, computed from line boundaries. */
function bodyLengthFor(
  node: SyntaxNodeRef,
  firstLine: { from: number; to: number },
  doc: EditorState["doc"],
  fenced: boolean,
): number {
  if (!fenced) return node.to - node.from;
  const length = doc.lineAt(node.to).from - firstLine.to - 2;
  return length > 0 ? length : 0;
}

/** Content between the block's first and last line (fence lines removed).
 *  Line arithmetic, never a substring search — the opening line may repeat a
 *  token that also appears in the body. */
export function blockBody(text: string): string {
  if (!fenceLine.test(text)) return text;
  const first = text.indexOf("\n");
  if (first < 0) return "";
  const last = text.lastIndexOf("\n");
  return last <= first ? "" : text.slice(first + 1, last);
}

/** Raw-source override for a block: the table chip or a find match. Focus
 *  gates it, so a background pane conceals raw tables. */
const TABLE_RAW_RULE: RevealRule = {
  granularity: "block",
  selectionMode: "search-only",
  allowRawOverride: "table",
};

/** Widget reveal: a collapsed caret shows the source; a non-empty selection
 *  keeps the widget rendered (ADR-0142), and find matches reveal too. */
const CARET_REVEAL_RULE: RevealRule = {
  granularity: "span",
  selectionMode: "caret-only",
};

/** Line-granular reveal for blocks that own their line: a collapsed caret
 *  anywhere on the line shows the raw source, matching Obsidian's inclusive
 *  whole-line embed overlap. */
const LINE_REVEAL_RULE: RevealRule = {
  granularity: "line",
  selectionMode: "caret-only",
};

function rawMode(ctx: DecorationContext, from: number, to: number): boolean {
  return isRevealed(revealContextFor(ctx), { from, to }, TABLE_RAW_RULE);
}

/**
 * Placement for a beside-source preview. A block widget is only legal at a
 * line boundary, and the math preview's DOM is block-level; a block whose
 * delimiters do not own their lines gets no preview (the raw source is the
 * presentation). Returns `null` when the preview cannot be placed safely.
 */
function previewPlacement(
  doc: EditorState["doc"],
  source: BlockSource,
  span: { readonly from: number; readonly to: number } = {
    from: source.from,
    to: source.to,
  },
): { pos: number; block: boolean } | null {
  const first = doc.lineAt(span.from);
  const last = doc.lineAt(span.to);
  noteDocBytes(first.text.length + last.text.length);
  const anchored =
    // `prefix` is the first line's container marker (`"> ".repeat(depth)` plus
    // indentation); a block that starts after real content projects to "".
    // The emitted span, not the node range, is what starts after the prefix:
    // a wikilink embed's `!` sits one position before its node.
    first.text.slice(0, span.from - first.from) === source.prefix &&
    last.text.slice(span.to - last.from).trim() === "";
  return anchored ? { pos: last.to, block: true } : null;
}

/** Reveal placement for an inline beside-source preview: its own row directly
 *  below the containing line, where a block widget is legal. */
function inlinePreviewPlacement(
  doc: EditorState["doc"],
  span: { readonly from: number; readonly to: number },
): { pos: number; block: boolean } | null {
  if (span.from >= span.to) return null;
  const line = doc.lineAt(Math.max(span.from, span.to - 1));
  return { pos: line.to, block: true };
}

/** Resolve a spec's declared reveal mode into the concrete rule and cache
 *  mode. `"line"` owns the whole line when the block anchors at its start and
 *  nothing but whitespace follows it; otherwise it behaves as inclusive span. */
function resolveBlockReveal(
  declared: "caret" | "line" | "never",
  doc: EditorState["doc"],
  source: BlockSource,
  span: { readonly from: number; readonly to: number },
): {
  reveal: "caret" | "line" | "never";
  rule: RevealRule | null;
} {
  if (declared === "never") return { reveal: "never", rule: null };
  if (declared === "line" && previewPlacement(doc, source, span) !== null) {
    return { reveal: "line", rule: LINE_REVEAL_RULE };
  }
  return { reveal: "caret", rule: CARET_REVEAL_RULE };
}

/**
 * Dispatch one syntax node to the registered specs. The first spec whose
 * `claim` returns true consumes the node; remaining specs never see it.
 * Emits at most one replace decoration per node.
 */
export function handleBlockWidgetsNode(
  node: SyntaxNodeRef,
  ctx: DecorationContext,
  collector: DecorationCollector,
  specs: readonly AnyBlockWidgetSpec[],
  host: BlockHost,
): BlockWidgetNodeResult {
  if (specs.length === 0) return { claimed: false, widgeted: false };
  const doc = ctx.state.doc;
  const name = node.type.name;
  const firstLine = doc.lineAt(node.from);
  noteDocBytes(firstLine.text.length);
  const embed =
    name === "WikiLink" &&
    node.from > 0 &&
    doc.sliceString(node.from - 1, node.from) === "!";
  // Claim is O(1) and allocation-light: the full block text and body are only
  // materialised once a spec has claimed the node.
  const probe: BlockProbe = {
    node: name,
    info: infoFor(name, node, firstLine.text, doc, embed),
    bodyLength: bodyLengthFor(node, firstLine, doc, fenceLine.test(firstLine.text)),
    raw: rawMode(ctx, node.from, node.to),
  };

  for (const spec of specs) {
    if (disabledSpecs.has(spec)) continue;
    let claims = false;
    try {
      claims = spec.claim(probe, host);
    } catch {
      disabledSpecs.add(spec);
      continue;
    }
    if (!claims) continue;

    const text = doc.sliceString(node.from, node.to);
    noteDocBytes(text.length);
    const prefix = containerPrefixAt(doc, node.from);
    const content = projectText(prefix.text, text);
    const source: BlockSource = {
      text,
      content,
      prefix: prefix.text,
      body: blockBody(content),
      info: probe.info,
      from: node.from,
      to: node.to,
      mode:
        ctx.state.facet(previewBuildModeFacet) === "document"
          ? "document"
          : ctx.state.facet(renderModeFacet) === "reading"
            ? "reading"
            : "live",
      raw: probe.raw,
      revealed: false,
      write: (next) => writeText(prefix.text, next),
    };

    let span: { from: number; to: number } | null;
    if (spec.span) {
      try {
        span = spec.span(source, host);
      } catch {
        disabledSpecs.add(spec);
        return { claimed: true, widgeted: false };
      }
      // An explicit `null` declines the node: it is claimed (no other spec may
      // render it) but stays raw source. Only a missing `span` uses the
      // default node span.
      if (span === null) return { claimed: true, widgeted: false };
    } else {
      span = { from: node.from, to: doc.lineAt(node.to).to };
    }
    if (span.from >= span.to) {
      return { claimed: true, widgeted: false };
    }

    // Kernel-owned caret reveal: in live mode, a focused collapsed caret
    // overlapping the reveal region shows the raw source by emitting no
    // replace. A non-empty selection covering or overlapping the span keeps
    // the widget rendered (ADR-0142): the rendered presentation stays stable
    // mid-selection. Focus is part of the gate: a background pane keeps its
    // rendered presentation instead of showing half-edited markdown.
    const resolvedReveal = resolveBlockReveal(
      spec.reveal ?? "caret",
      doc,
      source,
      span,
    );
    const reveal = resolvedReveal.reveal;
    if (reveal !== "never") {
      // Recorded whether the widget is emitted or omitted: the block cache
      // compares these spans on selection changes, so leaving a revealed
      // widget rebuilds the block set.
      collector.addRevealSpan?.(span.from, span.to, reveal);
    }
    const touched =
      resolvedReveal.rule !== null &&
      isRevealed(revealContextFor(ctx), span, resolvedReveal.rule);

    const buildWidget = (next: BlockSource): BlockWidget | null => {
      let request: DataRequest<unknown> | null = null;
      if (spec.fetch) {
        try {
          request = spec.fetch(next, host) as DataRequest<unknown> | null;
        } catch {
          disabledSpecs.add(spec);
          return null;
        }
        // `null` means the block has no data source here (e.g. no query engine
        // injected) — NOT that the widget should not render. Reading mode and
        // PDF export must still show something, so the widget mounts in `idle`
        // and the spec decides what idle looks like. `claim` returning false is
        // the only way to decline a node.
      }
      let height = -1;
      try {
        height = spec.height(next);
      } catch {
        height = -1;
      }
      return new BlockWidget({
        spec,
        specId: spec.id,
        key: request?.key ?? next.text,
        mode: next.mode,
        source: next,
        span,
        height,
        events: spec.events,
        reveal,
        host,
        request,
      });
    };

    if (reveal !== "never" && source.mode === "live" && touched) {
      // A spec that opts in keeps its rendered output on screen while the
      // source is edited: the same widget, mounted as a point below the block.
      let wantsPreview = false;
      if (spec.previewWhileEditing !== undefined) {
        try {
          wantsPreview =
            typeof spec.previewWhileEditing === "function"
              ? spec.previewWhileEditing(source)
              : spec.previewWhileEditing;
        } catch {
          disabledSpecs.add(spec);
        }
      }
      if (wantsPreview) {
        const placement = spec.blockLevel
          ? (previewPlacement(doc, source, span) ??
            inlinePreviewPlacement(doc, span))
          : previewPlacement(doc, source, span);
        if (placement) {
          const preview = buildWidget({ ...source, revealed: true });
          if (preview) {
            rebuildStats.widgets += 1;
            collector.addPoint?.(placement.pos, preview, placement.block);
          }
        }
      }
      return { claimed: true, widgeted: false };
    }

    const widget = buildWidget(source);
    if (!widget) return { claimed: true, widgeted: false };
    // A block replacement owns whole lines. An embed inside a paragraph is an
    // inline replacement: a block decoration there splits the surrounding
    // text into separate lines. The same line-ownership test decides whether
    // a beside-source preview can be placed below it. Specs that are
    // block-level by nature (note embeds, ADR-0144) still emit a block
    // decoration mid-paragraph: the surrounding text stays before/after it.
    const block =
      spec.blockLevel === true ||
      previewPlacement(doc, source, span) !== null;
    collector.addReplace(span.from, span.to, widget, block, true);
    rebuildStats.widgets += 1;
    return { claimed: true, widgeted: true };
  }
  return { claimed: false, widgeted: false };
}
