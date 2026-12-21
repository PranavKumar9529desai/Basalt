/**
 * Live Preview — the fused pre-order tree walk (ADR-043 split of
 * live-preview.ts), scoped to a window.
 *
 * `buildPreviewWindow` runs ONE decoration walk over the syntax-tree nodes that
 * intersect `window` (viewport + overscan + selection). It never walks the
 * document: a keystroke's cost is a function of what changed and what is
 * visible, not of document length (see `iterateWindow` for why
 * `tree.iterate({from,to})` is not enough).
 *
 * This module owns the walk skeleton: fast-skips, heading-7 candidate
 * tracking, code-block handling, the monotonic containment check, the parse
 * frontier decision, and the pipeline tail (frontmatter fallback, heading-7
 * line classes, tag marks, range sort). Node-type category dispatch lives in
 * `./dispatch`.
 *
 * The live engine reads the incremental tree CodeMirror already maintains;
 * forcing a parse stays off the edit path. `ensureSyntaxTree` is opt-in for
 * the export snapshot and for explicit test fixtures that request a budget.
 */
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { Decoration } from "@codemirror/view";
import { editorBenchmarkState } from "../../perf/benchmarkState";
import { logWalkBenchmark } from "./walk-benchmark";
import { renderModeFacet } from "../render-mode";
import { makeDecorationContext } from "./context";
import { handleCodeBlockNode } from "../code-blocks";
import { isBasaltFencedBlockNode } from "../../syntax/fenced-blocks";
import { handleFrontmatterFallback } from "../frontmatter";
import { handleHeading7Lines } from "../headings";
import { handleTagsInLine } from "../inline-marks";
import {
  type CodeBlockCursor,
  isInCodeBlockMonotonic,
  sortCodeBlockRanges,
} from "../types";
import {
  blockHostFacet,
  blockWidgetsFor,
  handleBlockWidgetsNode,
} from "../../block-widgets/registry";
import { FULL_PARSE_BUDGET_MS, PARSE_LOOKAHEAD_CHARS } from "./constants";
import { makeCollector } from "./range-collector";
import { iterateWindow, clampWindow, type PreviewWindow } from "./window";
import { noteDocBytes, rebuildStats } from "../../perf/rebuild-stats";
import { endSpan } from "../../perf/lens/spans";
import type { PreviewBuild } from "./preview-state";
import { dispatchNodeCategory } from "./dispatch";
import { handleTaskMarkerNode } from "../lists";
import { unparsedPlaceholder } from "../unparsed-placeholder";

export interface PreviewBuildOptions {
  hasFocus?: boolean;
  /** Force a parse budget (test seam). */
  budgetMs?: number;
  /**
   * "document" builds every block in the note (PDF export / print), which is
   * the one legitimate O(document) consumer. "window" (default) bounds the
   * walk to the given window.
   */
  mode?: "window" | "document";
  /** Include tag marks in the same build (default true). */
  tags?: boolean;
  /**
   * "all" (default) produces every decoration set. "inline" is the Tier 1
   * rebuild: it skips block-widget probing and construction (and the block
   * output sets entirely), so the inline provider can re-derive its viewport
   * slice without paying for widget work the block tier already did.
   */
  tier?: "all" | "inline";
}

/**
 * Build the preview decorations for `window` only. The walk never sees nodes
 * outside the window (except nodes that straddle its start, which are entered
 * whole so their block spans stay intact).
 */
export function buildPreviewWindow(
  state: EditorState,
  window: PreviewWindow,
  opts: PreviewBuildOptions = {},
): PreviewBuild {
  rebuildStats.builds += 1;
  const t0 = performance.now();
  const finishSpanned = (build: PreviewBuild): PreviewBuild => {
    endSpan("preview-build", t0);
    return build;
  };
  editorBenchmarkState.onTraceMark?.("preview-walk start");
  const doc = state.doc;
  const w = clampWindow(doc.length, window);
  const documentMode = opts.mode === "document";
  const inlineOnly = opts.tier === "inline";
  const renderMode = state.facet(renderModeFacet);

  // Source mode: raw markdown, syntax highlighting only. The preview engine
  // contributes no decorations at all; CM's highlighter keeps the colors.
  if (renderMode === "source") {
    return finishSpanned({
      decorations: Decoration.none,
      inlineDecorations: Decoration.none,
      blockDecorations: Decoration.none,
      atomicRanges: Decoration.none,
      revealSpans: [],
      codeBlockRanges: [],
      window: w,
      hasFocus: opts.hasFocus ?? false,
      mode: documentMode ? "document" : "window",
      complete: true,
    });
  }

  // Deferred parse readiness (ADR-0122): a keystroke reads the incremental
  // tree as-is. The editor schedules parse completion in an idle task and
  // rebuilds when the published tree advances. Only the export snapshot and explicit
  // fixtures pass `budgetMs`, which opts into a forced parse.
  // Lookahead gives scroll headroom (Obsidian uses viewport.to + 2000); it is
  // used as the forced-parse target, not as a reason to parse during editing.
  const parseTo = documentMode
    ? doc.length
    : Math.min(doc.length, w.to + PARSE_LOOKAHEAD_CHARS);
  const forceBudget = documentMode
    ? (opts.budgetMs ?? FULL_PARSE_BUDGET_MS)
    : opts.budgetMs;
  const forced =
    forceBudget === undefined
      ? undefined
      : ensureSyntaxTree(state, Math.max(parseTo, 1), forceBudget);
  const tree = forced ?? syntaxTree(state);
  const complete =
    forceBudget === undefined ? tree.length >= w.to : forced !== null;
  if (tree.length === 0 || tree.length <= w.from) {
    if (import.meta.env.DEV && editorBenchmarkState.debug) {
      console.log(
        `[live-preview] no parse for window ${w.from}-${w.to} treeLen=${tree.length}`,
      );
    }
    return finishSpanned({
      decorations: Decoration.none,
      inlineDecorations: Decoration.none,
      blockDecorations: Decoration.none,
      atomicRanges: Decoration.none,
      revealSpans: [],
      codeBlockRanges: [],
      window: w,
      hasFocus: opts.hasFocus ?? false,
      mode: documentMode ? "document" : "window",
      complete: false,
    });
  }

  /** End of parsed input; ranges at/after it may be truncated. */
  const frontier = complete ? Number.POSITIVE_INFINITY : tree.length;
  const {
    collector,
    finish,
    finishAtomic,
    finishInline,
    finishBlock,
    replacedRanges,
    revealSpans,
  } = makeCollector(frontier, { inlineOnly });

  // Reading mode never reveals raw syntax, regardless of caret/focus. The
  // reveal snapshot carries that: mark-hiding, heading-7 and every other
  // handler reads `reveal` instead of a pre-computed active line (see
  // render-mode.ts).
  const fullyRendered = renderMode === "reading";
  const ctx = makeDecorationContext(state, opts.hasFocus ?? false, w);

  // Block-widget specs are read once per rebuild (ADR-012 rule 2 — dispatch
  // happens inside this single walk). New widget types contribute here; they
  // never add another tree pass.
  const specs = blockWidgetsFor(state);
  const host = state.facet(blockHostFacet) ?? {};
  let frontmatterWidgeted = false;
  const markFrontmatterWidget = () => {
    frontmatterWidgeted = true;
  };

  const codeBlockCursor: CodeBlockCursor = { index: 0 };
  let heading7Candidates: number[] | undefined = undefined;

  iterateWindow(tree, w.from, w.to, (node) => {
    rebuildStats.nodesVisited += 1;
    const name = node.type.name;

    // 1. O(1) Fast-skip leaf & container nodes that never contribute decorations
    if (name === "Text" || name === "CodeText") {
      return false;
    }
    if (
      name === "Document" ||
      name === "BulletList" ||
      name === "OrderedList"
    ) {
      return;
    }

    // Track potential heading-7 lines when encountering Paragraph nodes (ADR-012).
    // CommonMark allows 0–3 leading spaces before a block marker, so the whole
    // indent band is matched consistently: `#######` after 2–3 spaces is the
    // same paragraph shape as after 0–1 and reaches the line scan too.
    if (name === "Paragraph") {
      const firstLine = doc.lineAt(node.from);
      noteDocBytes(firstLine.text.length);
      if (node.from < node.to && /^ {0,3}#######/.test(firstLine.text)) {
        (heading7Candidates ??= []).push(firstLine.number);
      }
      // Footnote definitions share the Paragraph node; the line class is the
      // whole presentation (no auto-numbered list yet).
      if (/^\[\^[^\]]+\]:/.test(firstLine.text)) {
        for (
          let ln = firstLine.number;
          ln <= doc.lineAt(node.to).number;
          ln++
        ) {
          collector.addLineClass(doc.line(ln).from, "cm-footnote-def");
        }
      }
      return;
    }

    // 2. Fences and indented code: one block, one owner. The block-widget
    // claim runs first so a rendered mermaid/dql/tasks/plugin block never
    // keeps the code chrome (background lines, concealed fences, copy flair)
    // painted around the widget. Code chrome runs only when the widget
    // declines (caret reveal / raw mode) or when no spec claims the fence.
    if (
      name === "FencedCode" ||
      name === "CodeBlock" ||
      isBasaltFencedBlockNode(name)
    ) {
      if (inlineOnly && isBasaltFencedBlockNode(name)) {
        // Block-widget-owned fence: the block tier renders the widget or its
        // raw reveal. Recording the range keeps tags out of it and keeps the
        // inline tier from painting chrome under a widget it did not build.
        ctx.codeBlockRanges.push({ from: node.from, to: node.to });
        return false;
      }
      const handled = inlineOnly
        ? { claimed: false, widgeted: false }
        : handleBlockWidgetsNode(node, ctx, collector, specs, host);
      if (handled.widgeted) return false;
      if (handleCodeBlockNode(node, w.from, w.to, ctx, collector)) {
        return false;
      }
      // Typed node claimed but declined: its raw source is on screen, but it
      // is still one code block — skip child tokens and record the range.
      ctx.codeBlockRanges.push({ from: node.from, to: node.to });
      return false;
    }

    // 3. Monotonic code block containment check (O(log N) -> amortized O(1), ADR-012)
    if (
      ctx.codeBlockRanges.length > 0 &&
      isInCodeBlockMonotonic(node.from, ctx.codeBlockRanges, codeBlockCursor)
    ) {
      return false;
    }

    // 4. Task checkboxes are inline list marks: the marker, its strikethrough
    //    and the signifier chips come from one handler in the same walk.
    if (name === "TaskMarker") {
      handleTaskMarkerNode(node, ctx, collector);
      return false;
    }

    // 5. Fast category dispatch (ADR-012) — node-type handlers in ./dispatch (true = don't descend)
    if (
      dispatchNodeCategory(
        name,
        node,
        ctx,
        collector,
        doc,
        specs,
        host,
        markFrontmatterWidget,
        inlineOnly,
      )
    ) {
      return false;
    }
  });

  // Pre-order traversal emits ranges in document order, but every consumer
  // below binary-searches them via isInCodeBlock, so sort once here instead of
  // trusting traversal order at each call site.
  sortCodeBlockRanges(ctx.codeBlockRanges);

  // Reading mode can safely reserve space for a window the parser has not
  // reached yet: replace the unparsed tail with a fixed-height placeholder so
  // layout does not jump when the tree grows. Editing surfaces never do this —
  // hiding editable text would be worse than a brief raw-markdown view.
  if (!complete && tree.length < w.to && fullyRendered) {
    const frontierLine = doc.lineAt(Math.max(tree.length, w.from));
    const from = Math.max(w.from, frontierLine.from);
    const to = doc.lineAt(w.to).to;
    if (to > from) {
      const endLine = doc.lineAt(to);
      const lines = Math.max(1, endLine.number - frontierLine.number + 1);
      collector.addReplaceUnclamped?.(
        from,
        to,
        unparsedPlaceholder(lines),
        true,
        false,
      );
    }
  }

  // Regex fallback for a frontmatter block the parser hasn't produced a node
  // for yet — only when a frontmatter widget is in play, the window includes
  // the start of the document, and nothing node-based decorated/rendered it.
  if (w.from === 0 && !frontmatterWidgeted) {
    handleFrontmatterFallback(ctx, collector);
  }

  // Heading-7 line classes within the window (bypasses line scans when no
  // candidate markers exist).
  handleHeading7Lines(w.from, w.to, ctx, collector, heading7Candidates ?? []);

  // Tag marks are a regex over the same window's lines — folded into this
  // build so there is no second viewport pass or cross-plugin ordering hazard.
  if (opts.tags !== false) {
    // The regex cannot know what the tree decided to render, so block it from
    // every range whose text is no longer (or not yet) live source: code
    // blocks, widget replaces (frontmatter, embeds, fences) and callouts
    // toggled to raw source. A raw callout only shows its source while the
    // reveal policy says so (focused, not pointer-held, live mode) — a blurred
    // pane renders the card, so its body tags must stay styled. All sorted by
    // `from` for the binary search.
    const rawCalloutsVisible =
      ctx.hasFocus &&
      !(ctx.reveal?.pointerHold ?? false) &&
      (ctx.reveal?.renderMode ?? "live") === "live";
    const tagBlockedRanges = [
      ...ctx.codeBlockRanges,
      ...replacedRanges(),
      ...(rawCalloutsVisible ? (ctx.reveal?.calloutRawRanges ?? []) : []),
    ].sort((a, b) => a.from - b.from);

    const startLine = doc.lineAt(w.from);
    const endLine = doc.lineAt(w.to);
    let line = startLine;
    while (line.number <= endLine.number) {
      const lineText = line.text;
      noteDocBytes(lineText.length);
      if (lineText.includes("#")) {
        handleTagsInLine(line.from, lineText, tagBlockedRanges, collector);
      }
      if (line.number >= endLine.number || line.to >= doc.length) break;
      line = doc.lineAt(line.to + 1);
    }
  }

  logWalkBenchmark(state, doc, t0);
  editorBenchmarkState.onTraceMark?.("preview-walk end");
  const finished: PreviewBuild = {
    decorations: inlineOnly ? Decoration.none : finish(),
    inlineDecorations: finishInline(),
    blockDecorations: inlineOnly ? Decoration.none : finishBlock(),
    atomicRanges: finishAtomic(),
    revealSpans: revealSpans(),
    codeBlockRanges: ctx.codeBlockRanges,
    window: w,
    hasFocus: opts.hasFocus ?? false,
    mode: documentMode ? "document" : "window",
    complete,
  };
  return finishSpanned(finished);
}

/**
 * Whole-document build. Kept for PDF export/print and for tests that assert
 * document-level output; the editor's live plugin never calls it.
 */
export function buildPreviewState(
  state: EditorState,
  hasFocus: boolean,
  budgetOverrideMs?: number,
): PreviewBuild {
  return buildPreviewWindow(
    state,
    { from: 0, to: state.doc.length },
    {
      hasFocus,
      mode: "document",
      ...(budgetOverrideMs !== undefined ? { budgetMs: budgetOverrideMs } : {}),
    },
  );
}
