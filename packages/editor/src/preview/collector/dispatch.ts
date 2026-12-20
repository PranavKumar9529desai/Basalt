/**
 * Live Preview — node-type category dispatch for the fused tree walk.
 *
 * Maps syntax node names to their decoration handlers (ADR-012 "fast category
 * dispatch"), extracted from `buildPreviewState` so node-type handling lives
 * beside the handler modules it calls (headings.ts, lists.ts, tables.ts,
 * embeds.ts, blockquotes.ts, callouts.ts, inline-marks.ts, mark-hiding.ts,
 * block-widgets). Single-pass invariant (ADR-012): called once per node
 * inside the walk's `enter` — no handler adds another tree pass.
 */
import type { EditorState } from "@codemirror/state";
import type { SyntaxNodeRef } from "@lezer/common";
import {
  type AnyBlockWidgetSpec,
  type BlockHost,
  handleBlockWidgetsNode,
} from "../../block-widgets/registry";
import { handleInlineMathNode } from "../../block-widgets/math-widget";
import { handleBlockquoteNode } from "../blockquotes";
import { handleCalloutNode } from "../callouts";
import { handleEmbedNode, handleMarkdownImageNode } from "../embeds";
import { handleHeadingNode } from "../headings";
import { handleInlineNode } from "../inline-marks";
import { handleListNode } from "../lists";
import {
  LINE_REVEAL,
  handleEscapeNode,
  handleMarkHidingNode,
  revealContextFor,
} from "../mark-hiding";
import { isRevealed } from "../reveal-policy";
import { handleTableNode } from "../tables";
import type { DecorationCollector, DecorationContext } from "../types";
import { horizontalRuleWidget } from "./hr-widget";

/**
 * Fast category dispatch for the fused pre-order walk: one node-name switch,
 * falling back to mark-hiding for unknown nodes.
 *
 * `onFrontmatterWidget` fires when the frontmatter widget produced a replace,
 * so the walk can skip its regex fallback without inspecting spec ids.
 * `inlineOnly` is the Tier 1 rebuild: block-widget specs are neither probed nor
 * constructed there, because the block tier already owns that output.
 *
 * @returns true when the walk must NOT descend into this node's children
 * (the original `return false` arms); false when traversal descends (the
 * original bare `return` arms).
 */
export function dispatchNodeCategory(
  name: string,
  node: SyntaxNodeRef,
  ctx: DecorationContext,
  collector: DecorationCollector,
  doc: EditorState["doc"],
  specs: readonly AnyBlockWidgetSpec[],
  host: BlockHost,
  onFrontmatterWidget: () => void,
  inlineOnly = false,
): boolean {
  const probeBlock = (target: SyntaxNodeRef) =>
    inlineOnly
      ? { claimed: false, widgeted: false }
      : handleBlockWidgetsNode(target, ctx, collector, specs, host);

  switch (name) {
    case "ATXHeading1":
    case "ATXHeading2":
    case "ATXHeading3":
    case "ATXHeading4":
    case "ATXHeading5":
    case "ATXHeading6":
    case "ATXHeading7":
    case "SetextHeading1":
    case "SetextHeading2":
      handleHeadingNode(node, ctx, collector);
      return false;

    case "Blockquote": {
      // A spec may claim the whole quote (plugin block widgets). Callouts are
      // not a widget: they paint line classes + the header widget and leave the
      // body as real lines so nested constructs render through the normal
      // dispatch. A collapsed callout returns true to skip its hidden body.
      const handled = probeBlock(node);
      if (handled.claimed) return true;

      const callout = handleCalloutNode(node, ctx, collector);
      if (!callout.callout) {
        handleBlockquoteNode(
          node,
          ctx.window.from,
          ctx.window.to,
          ctx,
          collector,
        );
      }
      return callout.collapsed;
    }
    case "ListItem":
      handleListNode(node, ctx, collector);
      return false;

    case "ListMark":
      handleListNode(node, ctx, collector);
      return false;

    case "Table": {
      const handled = probeBlock(node);
      if (handled.widgeted) return true;
      if (handleTableNode(node, ctx, collector)) {
        return true;
      }
      return false;
    }

    case "HorizontalRule": {
      const line = doc.lineAt(node.from);
      // One line, line-granular reveal: a collapsed caret anywhere on it edits
      // the rule's source. Recorded even while the widget is omitted, so the
      // block cache rebuilds when the caret leaves.
      collector.addRevealSpan?.(line.from, line.to, "line");
      if (
        !isRevealed(
          revealContextFor(ctx),
          { from: line.from, to: line.to },
          LINE_REVEAL,
        )
      ) {
        collector.addReplace(line.from, line.to, horizontalRuleWidget);
      }
      return true;
    }

    case "YAMLFrontMatter":
    case "Frontmatter": {
      const handled = probeBlock(node);
      if (handled.widgeted) onFrontmatterWidget();
      return true;
    }

    case "HTMLBlock":
    case "BlockMath": {
      probeBlock(node);
      return true;
    }

    case "WikiLink": {
      // Block widgets claim drawing embeds before the media/chip path:
      // `![[drawing]]` replaces with the rendered SVG, everything else
      // falls through to handleEmbedNode (media/chip) below.
      const handled = probeBlock(node);
      if (handled.widgeted) return true;
      if (handleEmbedNode(node, ctx, collector)) {
        // The chip/card is a line-granular replace: record the span whether it
        // was emitted or the caret revealed the source.
        collector.addRevealSpan?.(node.from, node.to, "line");
        return true;
      }
      handleInlineNode(node, collector, ctx.state, ctx.hasFocus, ctx.reveal);
      return false;
    }

    case "Image": {
      // Kernel specs claim local media images first (one embed pipeline for
      // wikilinks and markdown images); remote chips and unresolved fallbacks
      // stay with the preview handler below.
      const handled = probeBlock(node);
      if (handled.claimed) return true;
      if (handleMarkdownImageNode(node, ctx, collector)) {
        collector.addRevealSpan?.(node.from, node.to, "line");
        return true;
      }
      return false;
    }

    case "InlineMath":
      // The widget's span reveal is caret-only; recorded on the node so the
      // block cache rebuilds when the caret leaves the raw math source.
      collector.addRevealSpan?.(node.from, node.to, "caret");
      if (handleInlineMathNode(node, ctx, collector)) {
        return true;
      }
      return false;

    case "FootnoteRef":
    case "BlockId":
      handleInlineNode(node, collector, ctx.state, ctx.hasFocus, ctx.reveal);
      return false;

    case "InlineCode":
    case "Highlight":
    case "Strikethrough":
    case "HTMLTag":
    case "StrongEmphasis":
    case "Emphasis":
      handleInlineNode(node, collector, ctx.state, ctx.hasFocus, ctx.reveal);
      return false;

    case "Escape":
      handleEscapeNode(node, ctx, collector);
      return true;

    case "HeaderMark":
    case "QuoteMark":
    case "LinkMark":
    case "EmphasisMark":
    case "CodeMark":
    case "HighlightMark":
    case "StrikethroughMark":
    case "WikiLinkMark":
    case "EmbedMark":
    case "InlineMathMark":
    case "BlockMathMark":
      handleMarkHidingNode(node, ctx, collector);
      return true;

    default: {
      // Plugin seam: unknown node types get a block-widget pass before the
      // mark-hiding fallback — a plugin spec can claim any node (links,
      // custom inline/container nodes) and render it via the one walk.
      const handled = probeBlock(node);
      if (handled.widgeted) return true;
      handleMarkHidingNode(node, ctx, collector);
      return false;
    }
  }
}
