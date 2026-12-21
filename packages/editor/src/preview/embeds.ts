import { basename } from "@workspace/utils";
import type { SyntaxNodeRef } from "@lezer/common";
import { EditorView, WidgetType } from "@codemirror/view";
import { renderModeFacet } from "./render-mode";
import { revealContextFor } from "./callouts";
import { isRevealed, type RevealRule } from "./reveal-policy";
import type { DecorationCollector, DecorationContext } from "./types";
import {
  classifyMediaExtension,
  embedTargetFromWikiLink,
  extensionOf,
  MARKDOWN_IMAGE_RE,
  parseEmbedDimensions,
} from "../input/embed-utils";
import {
  EmbedHtmlCardWidget,
  isHtmlWidgetTarget,
} from "./html-card";
import { isEmbedSelected } from "../input/embed-state";
import {
  setWidgetSpan,
  syncWidgetSelection,
} from "../input/widget-selection-overlay";
import { RemoteImageChipWidget } from "./remote-image";
import { rebuildStats } from "../perf/rebuild-stats";

/**
 * Embed fallbacks and non-media embeds. Resolved media is claimed by the
 * `media` block-widget spec before these handlers run; what is left here is
 * the unresolved chip, the HTML widget card, and the remote-image chip (whose
 * bytes are never fetched during decoration).
 *
 * Fused into live-preview's single tree walk, so it happens in the same
 * decoration pass as every other surface.
 */

/** Class applied to the embed chip element. */
const EMBED_CHIP_CLASS = "cm-embed-chip";

/** Source reveal for an embed: the caret on its line shows the markdown to
 *  edit. A non-empty selection keeps the rendered widget (ADR-0142), and a
 *  find match reveals so a hit does not stay hidden behind a widget. */
const EMBED_REVEAL_RULE: RevealRule = {
  granularity: "line",
  selectionMode: "caret-only",
};

/** The remote-image chip renders in every caret state (its bytes are not
 *  loaded in place); only a find match opens the source under it. */
const EMBED_SEARCH_RULE: RevealRule = {
  granularity: "span",
  selectionMode: "search-only",
};

/** Base theme for the embed chip. */
export const EMBED_PREVIEW_THEME = EditorView.baseTheme({
  [`.${EMBED_CHIP_CLASS}`]: {
    display: "inline-flex",
    alignItems: "center",
    gap: "4px",
    padding: "1px 6px",
    borderRadius: "4px",
    backgroundColor: "var(--sat-surface-3, #1e293b)",
    color: "var(--sat-text-muted, #94a3b8)",
    fontSize: "0.8em",
    lineHeight: "1.4",
    verticalAlign: "baseline",
    cursor: "pointer",
    whiteSpace: "nowrap",
    maxWidth: "200px",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  [`.${EMBED_CHIP_CLASS}:hover`]: {
    backgroundColor: "var(--sat-accent-primary, #3b82f6)",
    color: "var(--sat-text-on-accent, #fff)",
  },
  [`.${EMBED_CHIP_CLASS} .cm-embed-icon`]: {
    fontSize: "1em",
    flexShrink: 0,
  },
});

/** Icon by file type (inferred from extension). */
function embedIcon(target: string): string {
  const kind = classifyMediaExtension(extensionOf(target));
  if (kind === "image") return "🖼";
  if (kind === "video") return "🎬";
  if (kind === "audio") return "🎵";
  if (kind === "pdf") return "📄";
  return "📎";
}

/** Build the widget DOM element for an embed chip. */
function createEmbedChip(target: string): HTMLElement {
  const el = document.createElement("span");
  el.className = EMBED_CHIP_CLASS;
  el.title = target;

  const icon = document.createElement("span");
  icon.className = "cm-embed-icon";
  icon.textContent = embedIcon(target);
  el.appendChild(icon);

  const label = document.createElement("span");
  label.textContent = basename(target) || target;
  el.appendChild(label);

  return el;
}

/** Widget rendering the compact inline embed chip in live preview. */
class EmbedChipWidget extends WidgetType {
  constructor(
    private readonly target: string,
    private readonly from?: number,
    private readonly to?: number,
  ) {
    super();
  }

  private get spanLength(): number | undefined {
    return this.from !== undefined && this.to !== undefined
      ? this.to - this.from
      : undefined;
  }

  toDOM(view?: EditorView): HTMLElement {
    const el = createEmbedChip(this.target);
    el.dataset.widgetTarget = this.target;
    setWidgetSpan(el, this.from, this.to);
    if (view) syncWidgetSelection(el, view.state, this.from, this.to);
    return el;
  }

  updateDOM(dom: HTMLElement): boolean {
    if (!dom.classList.contains(EMBED_CHIP_CLASS)) return false;
    if (dom.dataset.widgetTarget !== this.target) return false;
    setWidgetSpan(dom, this.from, this.to);
    return true;
  }

  /** Two widgets are equal if they display the same target and span length. */
  eq(other: EmbedChipWidget): boolean {
    return this.target === other.target && this.spanLength === other.spanLength;
  }
}

/**
 * Handles a `WikiLink` node that is an embed (`![[target]]`): replaces the
 * whole span with real media in every caret state (ADR-084 part C — live
 * preview is read-mostly for embeds; the raw syntax is edited in source mode,
 * so unlike bullets/HR there is no WYSIWYM reveal for valid media). Unresolved
 * targets keep the chip fallback, and — because a broken embed still needs
 * fixing — the caret reveal remains for them: raw source under the caret,
 * chip off it. Reading mode returns without emitting anything — the
 * reading-mode media plugin owns that span. Returns true when a replace was
 * emitted (or the node was an embed that was intentionally left raw so
 * children aren't double-handled).
 */
export function handleEmbedNode(
  node: SyntaxNodeRef,
  ctx: DecorationContext,
  collector: DecorationCollector,
): boolean {
  if (node.type.name !== "WikiLink") return false;

  const embed = embedTargetFromWikiLink(ctx.state, node);
  if (!embed) return false;

  if (ctx.state.facet(renderModeFacet) === "reading") return true;

  const reveal = revealContextFor(ctx);
  const embedSpan = { from: embed.from, to: embed.to };

  if (isHtmlWidgetTarget(embed.target)) {
    // Cursor-aware reveal: raw source while the caret is on the embed's line,
    // the card off it (html-block widget behaviour). A non-empty selection
    // keeps the card rendered (ADR-0142). `resolveAsset` is never consulted —
    // it refuses `.html` by design.
    if (isRevealed(reveal, embedSpan, EMBED_REVEAL_RULE)) return true;
    collector.addReplace(
      embed.from,
      embed.to,
      new EmbedHtmlCardWidget(embed.target, embed.from, embed.to, true, {
        width: embed.width,
        height: embed.height,
        alt: embed.alt,
      }),
    );
    return true;
  }

  if (isRevealed(reveal, embedSpan, EMBED_REVEAL_RULE)) return true;

  collector.addReplace(
    embed.from,
    embed.to,
    new EmbedChipWidget(embed.target, embed.from, embed.to),
  );
  return true;
}

const REMOTE_URL_RE = /^https?:\/\//i;

/**
 * Handles standard markdown `![alt](url)` and `![alt|width](url)` image nodes.
 * Renders real media in live preview if resolvable, or falls back to an embed chip.
 */
export function handleMarkdownImageNode(
  node: SyntaxNodeRef,
  ctx: DecorationContext,
  collector: DecorationCollector,
): boolean {
  if (node.type.name !== "Image") return false;

  const fullText = ctx.state.doc.sliceString(node.from, node.to);
  const match = fullText.match(MARKDOWN_IMAGE_RE);
  if (!match) return false;

  if (ctx.state.facet(renderModeFacet) === "reading") return true;

  const rawAlt = match[1];
  const target = match[2];
  const dimensions = parseEmbedDimensions(rawAlt);
  const reveal = revealContextFor(ctx);
  const imageSpan = { from: node.from, to: node.to };

  // A remote image is never loaded in place: the production CSP has no
  // `https:` in `img-src`, so the honest surface is a chip whose one action
  // materializes the bytes through the host's allowlisted fetch.
  if (REMOTE_URL_RE.test(target)) {
    // The chip is the presentation in every caret state; only a find match
    // opens the source under it.
    if (isRevealed(reveal, imageSpan, EMBED_SEARCH_RULE)) return true;
    rebuildStats.widgets += 1;
    collector.addReplace(
      node.from,
      node.to,
      new RemoteImageChipWidget(
        target,
        // Only a real caption: a size-only suffix (`|320x200`) is not alt text.
        dimensions.alt ?? (dimensions.width ? "" : rawAlt),
        dimensions,
        node.from,
        node.to,
        isEmbedSelected(ctx.state, node.from, node.to),
      ),
      false,
      // Selectable even before the bytes are local; the chip's Save action
      // stays a pointer gesture.
      true,
    );
    return true;
  }

  if (isRevealed(reveal, imageSpan, EMBED_REVEAL_RULE)) return true;

  collector.addReplace(
    node.from,
    node.to,
    new EmbedChipWidget(target, node.from, node.to),
  );
  return true;
}
