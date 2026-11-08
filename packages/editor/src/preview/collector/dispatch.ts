/**
 * Live Preview — node-type category dispatch for the fused tree walk.
 *
 * Maps syntax node names to their decoration handlers (ADR-033 "fast category
 * dispatch"), extracted from `buildPreviewState` so node-type handling lives
 * beside the handler modules it calls (headings.ts, lists.ts, tables.ts,
 * embeds.ts, blockquotes.ts, callouts.ts, inline-marks.ts, mark-hiding.ts,
 * block-widgets). Single-pass invariant (ADR-012): called once per node
 * inside the walk's `enter` — no handler adds another tree pass.
 */
import type { EditorState } from "@codemirror/state";
import type { SyntaxNodeRef } from "@lezer/common";
import {
  type BlockWidgetEnv,
  type BlockWidgetSpec,
  handleBlockWidgetsNode,
} from "../../block-widgets/registry";
import { handleInlineMathNode } from "../../block-widgets/math-widget";
import { handleBlockquoteNode } from "../blockquotes";
import { handleCalloutNode } from "../callouts";
import { handleEmbedNode, handleMarkdownImageNode } from "../embeds";
import { handleHeadingNode } from "../headings";
import { handleInlineNode } from "../inline-marks";
import { handleListNode } from "../lists";
import { handleEscapeNode, handleMarkHidingNode } from "../mark-hiding";
import { handleTableNode } from "../tables";
import type { DecorationCollector, DecorationContext } from "../types";
import { horizontalRuleWidget } from "./hr-widget";

/**
 * Frontmatter-widget outcomes from the block-widget arms of the category
 * dispatch. Shared with the walk so the regex fallback in `buildPreviewState`
 * can decide whether a node-based presentation already covered the block.
 * Mutable status bag (same pattern as `CodeBlockCursor`) — no return plumbing.
 */
export interface FrontmatterFlags {
  found: boolean;
  widgeted: boolean;
}

/**
 * Fast category dispatch for the fused pre-order walk: one node-name switch,
 * falling back to mark-hiding for unknown nodes.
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
  specs: readonly BlockWidgetSpec<unknown>[],
  models: Record<string, unknown[]>,
  frontmatter: FrontmatterFlags,
  env: BlockWidgetEnv,
): boolean {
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
      const handled = handleBlockWidgetsNode(
        node,
        ctx,
        collector,
        models,
        specs,
        env,
      );
      if (handled.widgeted) {
        return true;
      }
      if (!handleCalloutNode(node, ctx, collector)) {
        handleBlockquoteNode(
          node,
          ctx.window.from,
          ctx.window.to,
          ctx,
          collector,
        );
      }
      return false;
    }
    case "ListItem":
      handleListNode(node, ctx, collector);
      return false;

    case "ListMark":
      handleListNode(node, ctx, collector);
      return false;

    case "Table": {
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
      if (handleTableNode(node, ctx, collector)) {
        return true;
      }
      return false;
    }

    case "HorizontalRule": {
      const line = doc.lineAt(node.from);
      const onActiveLine = ctx.activeLine?.number === line.number;
      if (!onActiveLine) {
        collector.addReplace(line.from, line.to, horizontalRuleWidget);
      }
      return true;
    }

    case "HTMLBlock":
    case "YAMLFrontMatter":
    case "Frontmatter":
    case "BlockMath": {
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
      return true;
    }

    case "WikiLink": {
      // Block widgets claim drawing embeds before the media/chip path:
      // `![[drawing]]` replaces with the rendered SVG, everything else
      // falls through to handleEmbedNode (media/chip) below.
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
      if (handled.widgeted) return true;
      if (handleEmbedNode(node, ctx, collector)) {
        return true;
      }
      handleInlineNode(node, collector, ctx.state);
      return false;
    }

    case "Image": {
      if (handleMarkdownImageNode(node, ctx, collector)) {
        return true;
      }
      return false;
    }

    case "InlineMath":
      if (handleInlineMathNode(node, ctx, collector)) {
        return true;
      }
      return false;

    case "FootnoteRef":
    case "BlockId":
      handleInlineNode(node, collector, ctx.state);
      return false;

    case "InlineCode":
    case "Highlight":
    case "Strikethrough":
    case "HTMLTag":
    case "StrongEmphasis":
    case "Emphasis":
      handleInlineNode(node, collector, ctx.state);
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
        return true;
      }
      handleMarkHidingNode(node, ctx, collector);
      return false;
    }
  }
}
