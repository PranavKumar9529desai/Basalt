/**
 * Live Preview — the fused pre-order tree walk (ADR-031 split of
 * live-preview.ts).
 *
 * `buildPreviewState` runs the single decoration walk over the syntax tree
 * inside StateField create/update — no view access. This module owns the walk
 * skeleton: fast-skips, heading-7 candidate tracking, code-block handling,
 * the monotonic containment check, the ensureSyntaxTree budget, and the
 * pipeline tail (frontmatter fallback, heading-7 line classes, range sort).
 * Node-type category dispatch lives in `./dispatch`; pipeline invariants (ADR-012) in live-preview.ts.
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
import {
  type CodeBlockCursor,
  isInCodeBlockMonotonic,
  sortCodeBlockRanges,
} from "../types";
import {
  blockWidgetsFor,
  handleBlockWidgetsNode,
} from "../../block-widgets/registry";
import {
  LAZY_DOC_THRESHOLD,
  FULL_PARSE_BUDGET_MS,
  PARSE_BUDGET_MS,
} from "./constants";
import { makeCollector } from "./range-collector";
import { rebuildStats } from "../../perf/rebuild-stats";
import type { PreviewState } from "./preview-state";
import { dispatchNodeCategory, type FrontmatterFlags } from "./dispatch";

/**
 * Build all live-preview decorations for `state` in ONE pre-order walk of the
 * syntax tree. Runs inside StateField create/update — no view access.
 */
export function buildPreviewState(
  state: EditorState,
  hasFocus: boolean,
  /** Test seam: force a parse budget so the partial-tree path is reachable
   *  deterministically. Omit in production — the budget is doc-size adaptive. */
  budgetOverrideMs?: number,
): PreviewState {
  rebuildStats.builds += 1;
  const t0 = performance.now();
  noteOpenTrace.mark("preview-walk start");
  const headPos = state.selection.main.head;
  const doc = state.doc;

  // Full-document coverage is required for StateField-provided line/replace
  // decorations. Budgeted so first paint on huge notes is never blocked; once
  // parsed, subsequent calls short-circuit. Small docs get a generous budget —
  // they re-walk synchronously per keystroke and must finish in one pass. Huge
  // docs cap each forced parse to ~1 frame: the keystroke path is lazy there,
  // and `previewScheduler` + CM's background parse worker grow the tree to full
  // coverage on idle between interactions.
  const budget =
    budgetOverrideMs ??
    (doc.length <= LAZY_DOC_THRESHOLD ? FULL_PARSE_BUDGET_MS : PARSE_BUDGET_MS);
  const completeTree = ensureSyntaxTree(state, doc.length, budget);
  // Budget hit on a large note: decorate the parsed prefix instead of
  // discarding everything. A partial tree used to mean `Decoration.none`, so a
  // 500KB+ note rendered as raw markdown and the idle scheduler re-attempted
  // the full parse every tick (measured: 0 block widgets, 24-138ms frame
  // spikes). The walk now covers what the parser has actually produced and
  // reports `complete: false`, so the scheduler keeps growing coverage — and
  // the visible part of the document is decorated from the first pass.
  const tree = completeTree ?? syntaxTree(state);
  const complete = completeTree !== null;
  if (tree.length === 0) {
    if (import.meta.env.DEV && editorBenchmarkState.debug) {
      console.log(
        `[live-preview] no parse yet — no decorations docLen=${doc.length}`,
      );
    }
    return {
      decorations: Decoration.none,
      atomicRanges: Decoration.none,
      codeBlockRanges: [],
      widgetModels: {},
      focused: hasFocus,
      complete: false,
    };
  }
  /**
   * End of parsed input. On a partial tree every range at or past this offset
   * may belong to a truncated construct, so the collector drops it and the
   * next idle pass covers it once the parser moves on.
   */
  const frontier = complete ? Number.POSITIVE_INFINITY : tree.length;
  const { collector, finish, finishAtomic } = makeCollector(frontier);

  // Reading mode never reveals raw syntax, regardless of caret/focus — force
  // activeLine to null so mark-hiding, heading-7, and other reveal logic always
  // render the rich presentation (see render-mode.ts).
  const fullyRendered = state.facet(renderModeFacet) === "reading";
  const pointerHold = state.field(pointerHoldField, false) ?? false;
  const ctx = makeDecorationContext(
    state,
    hasFocus,
    headPos,
    fullyRendered,
    pointerHold,
  );

  // Block-widget specs are read once per rebuild (ADR-012 rule 2 — dispatch
  // happens inside this single walk). New widget types contribute here; they
  // never add another tree pass.
  const specs = blockWidgetsFor(state);
  const hasFrontmatter = specs.some((s) => s.id === "frontmatter");
  const models: Record<string, unknown[]> = {};
  const frontmatter: FrontmatterFlags = { found: false, widgeted: false };

  const codeBlockCursor: CodeBlockCursor = { index: 0 };
  let heading7Candidates: number[] | undefined = undefined;

  tree.iterate({
    enter(node) {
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
        );
        if (handled.found) {
          if (handled.widgeted) frontmatter.widgeted = true;
          frontmatter.found = true;
          return false;
        }
        if (handleCodeBlockNode(node, 0, doc.length, ctx, collector)) {
          return false;
        }
        ctx.codeBlockRanges.push({ from: node.from, to: node.to });
        return false;
      }

      // 2b. Typed block nodes (TasksQuery/DqlQuery/Mermaid/plugin nodes) +
      // indented code blocks: line classes first, then the widget dispatch.
      if (name === "CodeBlock" || isBasaltFencedBlockNode(name)) {
        if (handleCodeBlockNode(node, 0, doc.length, ctx, collector)) {
          return false;
        }
        const handled = handleBlockWidgetsNode(
          node,
          ctx,
          collector,
          models,
          specs,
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
        )
      ) {
        return false;
      }
    },
  });

  // Regex fallback for a frontmatter block the parser hasn't produced a node
  // for yet — only when a frontmatter widget is in play and nothing node-based
  // decorated/rendered it (covers dim mode and the pre-parse flash window).
  if (hasFrontmatter && !frontmatter.found && !frontmatter.widgeted) {
    handleFrontmatterFallback(ctx, collector);
  }

  // Heading-7 line classes (bypasses full-doc line scans if no candidate markers exist)
  handleHeading7Lines(0, doc.length, ctx, collector, heading7Candidates ?? []);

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
    focused: hasFocus,
    complete,
  };
}
