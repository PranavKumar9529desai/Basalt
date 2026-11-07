/**
 * Live Preview — the fused pre-order tree walk (ADR-031 split of
 * live-preview.ts), scoped to a window.
 *
 * `buildPreviewWindow` runs ONE decoration walk over the syntax-tree nodes that
 * intersect `window` (viewport + overscan + selection). It never walks the
 * document: a keystroke's cost is a function of what changed and what is
 * visible, not of document length (see `iterateWindow` for why
 * `tree.iterate({from,to})` is not enough).
 *
 * This module owns the walk skeleton: fast-skips, heading-7 candidate
 * tracking, code-block handling, the monotonic containment check, the
 * `ensureSyntaxTree` budget, and the pipeline tail (frontmatter fallback,
 * heading-7 line classes, tag marks, range sort). Node-type category dispatch
 * lives in `./dispatch`.
 */
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { Decoration } from "@codemirror/view";
import { editorBenchmarkState } from "../../perf/benchmarkState";
import { logWalkBenchmark } from "./walk-benchmark";
import { noteOpenTrace } from "../../perf/note-open-trace";
import { renderModeFacet } from "../render-mode";
import { makeDecorationContext } from "./context";
import { pointerHoldField } from "../pointer-hold";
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
  blockWidgetsFor,
  handleBlockWidgetsNode,
  type BlockWidgetEnv,
} from "../../block-widgets/registry";
import {
  FULL_PARSE_BUDGET_MS,
  PARSE_BUDGET_MS,
  PARSE_LOOKAHEAD_CHARS,
} from "./constants";
import { makeCollector } from "./range-collector";
import { iterateWindow, clampWindow, type PreviewWindow } from "./window";
import { rebuildStats } from "../../perf/rebuild-stats";
import type { PreviewBuild } from "./preview-state";
import { dispatchNodeCategory, type FrontmatterFlags } from "./dispatch";
import { frontmatterParserFacet } from "../../block-widgets/frontmatter-block";
import { drawingSvgFacet } from "../../facets";
import { isTableInRawMode } from "../../block-widgets/table-state";
import { isEmbedInRawMode } from "../../input/embed-state";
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
  noteOpenTrace.mark("preview-walk start");
  const doc = state.doc;
  const w = clampWindow(doc.length, window);
  const documentMode = opts.mode === "document";
  const headPos = state.selection.main.head;
  const renderMode = state.facet(renderModeFacet);

  // Source mode: raw markdown, syntax highlighting only. The preview engine
  // contributes no decorations at all; CM's highlighter keeps the colors.
  if (renderMode === "source") {
    return {
      decorations: Decoration.none,
      atomicRanges: Decoration.none,
      codeBlockRanges: [],
      widgetModels: {},
      window: w,
      hasFocus: opts.hasFocus ?? false,
      mode: documentMode ? "document" : "window",
      complete: true,
      parsedTo: w.to,
      mapped: false,
    };
  }

  // Parse only as far as the window needs. Large notes are budgeted to ~1
  // frame; when the budget is hit we decorate the parsed prefix (frontier
  // clamp below) and the view plugin rebuilds when the background parse grows
  // the tree.
  const budget =
    opts.budgetMs ?? (documentMode ? FULL_PARSE_BUDGET_MS : PARSE_BUDGET_MS);
  // Lookahead gives scroll headroom (Obsidian uses viewport.to + 2000): the
  // parse often finishes this frame, so the next screenful is already built.
  const parseTo = documentMode
    ? doc.length
    : Math.min(doc.length, w.to + PARSE_LOOKAHEAD_CHARS);
  const completeTree = ensureSyntaxTree(state, Math.max(parseTo, 1), budget);
  const tree = completeTree ?? syntaxTree(state);
  const complete = completeTree !== null;
  if (tree.length === 0 || tree.length <= w.from) {
    if (import.meta.env.DEV && editorBenchmarkState.debug) {
      console.log(
        `[live-preview] no parse for window ${w.from}-${w.to} treeLen=${tree.length}`,
      );
    }
    return {
      decorations: Decoration.none,
      atomicRanges: Decoration.none,
      codeBlockRanges: [],
      widgetModels: {},
      window: w,
      hasFocus: opts.hasFocus ?? false,
      mode: documentMode ? "document" : "window",
      complete: false,
      parsedTo: tree.length,
      mapped: false,
    };
  }

  /** End of parsed input; ranges at/after it may be truncated. */
  const frontier = complete ? Number.POSITIVE_INFINITY : tree.length;
  const { collector, finish, finishAtomic } = makeCollector(frontier);

  // Reading mode never reveals raw syntax, regardless of caret/focus — force
  // activeLine to null so mark-hiding, heading-7, and other reveal logic always
  // render the rich presentation (see render-mode.ts).
  const fullyRendered = renderMode === "reading";
  const pointerHold = state.field(pointerHoldField, false) ?? false;
  const ctx = makeDecorationContext(
    state,
    opts.hasFocus ?? false,
    headPos,
    fullyRendered,
    pointerHold,
    w,
  );

  // Block-widget specs are read once per rebuild (ADR-012 rule 2 — dispatch
  // happens inside this single walk). New widget types contribute here; they
  // never add another tree pass.
  const specs = blockWidgetsFor(state);
  const hasFrontmatter = specs.some((s) => s.id === "frontmatter");
  const models: Record<string, unknown[]> = {};
  const frontmatter: FrontmatterFlags = { found: false, widgeted: false };

  const env: BlockWidgetEnv = {
    renderMode: fullyRendered ? "reading" : "live",
    headPos,
    docLength: doc.length,
    window: w,
    text: (from, to) => {
      const end = to ?? doc.length;
      rebuildStats.docBytesVisited += Math.max(0, end - from);
      return doc.sliceString(from, end);
    },
    lineAt: (pos) => doc.lineAt(pos),
    frontmatterParser: state.facet(frontmatterParserFacet),
    hasDrawingSvg: Boolean(state.facet(drawingSvgFacet)),
    tableRawMode: (from, to) => isTableInRawMode(state, from, to),
    embedRawMode: (from, to) => isEmbedInRawMode(state, from, to),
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

    // Track potential heading-7 lines when encountering Paragraph nodes (ADR-033)
    if (name === "Paragraph") {
      if (node.from < node.to) {
        const sample = doc.sliceString(
          node.from,
          Math.min(node.to, node.from + 9),
        );
        if (sample.startsWith("#######") || sample.startsWith(" #######")) {
          (heading7Candidates ??= []).push(doc.lineAt(node.from).number);
        }
      }
      // Footnote definitions share the Paragraph node; the line class is the
      // whole presentation (no auto-numbered list yet).
      const firstLine = doc.lineAt(node.from);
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

    // 2a. Plain fenced code: plugin widget specs get the first shot at an
    // unclaimed fence (a spec matching "FencedCode" + a tag check). Only
    // when nothing claims it does the code-block chrome own it.
    if (name === "FencedCode") {
      const handled = handleBlockWidgetsNode(
        node,
        ctx,
        collector,
        models,
        specs,
        env,
      );
      if (handled.found) {
        if (handled.widgeted) frontmatter.widgeted = true;
        frontmatter.found = true;
        return false;
      }
      if (handleCodeBlockNode(node, w.from, w.to, ctx, collector)) {
        return false;
      }
      ctx.codeBlockRanges.push({ from: node.from, to: node.to });
      return false;
    }

    // 2b. Typed block nodes (TasksQuery/DqlQuery/Mermaid/plugin nodes) +
    // indented code blocks: line classes first, then the widget dispatch.
    if (name === "CodeBlock" || isBasaltFencedBlockNode(name)) {
      if (handleCodeBlockNode(node, w.from, w.to, ctx, collector)) {
        return false;
      }
      const handled = handleBlockWidgetsNode(
        node,
        ctx,
        collector,
        models,
        specs,
        env,
      );
      if (handled.found) frontmatter.found = true;
      if (handled.widgeted) frontmatter.widgeted = true;
      if (handled.found) {
        return false;
      }
      // Block widget in raw edit mode: record range and skip descending into child tokens
      ctx.codeBlockRanges.push({ from: node.from, to: node.to });
      return false;
    }

    // 3. Monotonic code block containment check (O(log N) -> amortized O(1), ADR-033)
    if (
      ctx.codeBlockRanges.length > 0 &&
      isInCodeBlockMonotonic(node.from, ctx.codeBlockRanges, codeBlockCursor)
    ) {
      return false;
    }

    // 4. Fast category dispatch (ADR-033) — node-type handlers in ./dispatch (true = don't descend)
    if (
      dispatchNodeCategory(
        name,
        node,
        ctx,
        collector,
        doc,
        specs,
        models,
        frontmatter,
        env,
      )
    ) {
      return false;
    }
  });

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
  if (
    hasFrontmatter &&
    w.from === 0 &&
    !frontmatter.found &&
    !frontmatter.widgeted
  ) {
    handleFrontmatterFallback(ctx, collector);
  }

  // Heading-7 line classes within the window (bypasses line scans when no
  // candidate markers exist).
  handleHeading7Lines(w.from, w.to, ctx, collector, heading7Candidates ?? []);

  // Tag marks are a regex over the same window's lines — folded into this
  // build so there is no second viewport pass or cross-plugin ordering hazard.
  if (opts.tags !== false) {
    const startLine = doc.lineAt(w.from);
    const endLine = doc.lineAt(w.to);
    let line = startLine;
    while (line.number <= endLine.number) {
      if (line.text.includes("#")) {
        handleTagsInLine(line.from, line.text, ctx.codeBlockRanges, collector);
      }
      if (line.number >= endLine.number || line.to >= doc.length) break;
      line = doc.lineAt(line.to + 1);
    }
  }

  // Pre-order traversal emits ranges in document order, but the binary-search
  // contract of isInCodeBlock deserves a cheap defensive sort.
  sortCodeBlockRanges(ctx.codeBlockRanges);
  logWalkBenchmark(state, doc, t0);
  noteOpenTrace.mark("preview-walk end");
  return {
    decorations: finish(),
    atomicRanges: finishAtomic(),
    codeBlockRanges: ctx.codeBlockRanges,
    widgetModels: models,
    window: w,
    hasFocus: opts.hasFocus ?? false,
    mode: documentMode ? "document" : "window",
    complete,
    parsedTo: complete ? w.to : Math.min(w.to, tree.length),
    mapped: false,
  };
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
