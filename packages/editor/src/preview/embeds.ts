import { basename } from "@workspace/utils";
import type { SyntaxNodeRef } from "@lezer/common";
import { EditorView, WidgetType } from "@codemirror/view";
import { renderModeFacet } from "./render-mode";
import type { DecorationCollector, DecorationContext } from "./types";
import {
  classifyMediaExtension,
  embedTargetFromWikiLink,
  extensionOf,
  parseEmbedDimensions,
} from "../input/embed-utils";
import {
  buildEmbedWidget,
  EmbedHtmlCardWidget,
  isHtmlWidgetTarget,
} from "../input/embed-media";
import { isEmbedInRawMode } from "../input/embed-state";
import { materializeRemoteImageFacet, resolveAssetFacet } from "../facets";
import { rebuildStats } from "../perf/rebuild-stats";

/**
 * Live-preview embed handling — `![[target]]` renders as real
 * `<img>/<video>/<audio>` media in every caret state (ADR-027 part C; Obsidian
 * parity — live preview is read-mostly for embeds, raw syntax is edited in
 * source mode). Unresolvable targets keep a compact fallback chip — never a
 * broken media element. Reading mode is left untouched: the reading-mode media
 * plugin (`embed-media.ts`) owns that surface.
 *
 * Fused into live-preview's single tree walk, so it happens in the same
 * decoration pass as every other surface.
 */

/** Class applied to the embed chip element. */
const EMBED_CHIP_CLASS = "cm-embed-chip";

/** Class applied to the remote-image chip (blocked by `img-src`). */
const REMOTE_IMAGE_CLASS = "cm-remote-image";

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
  // A remote `![](https://…)` is blocked by the production `img-src` (no
  // `https:`), so it renders as this chip instead of a broken image. The only
  // egress is the explicit "Save" gesture, which goes through the host's
  // allowlisted fetch — never the renderer.
  [`.${REMOTE_IMAGE_CLASS}`]: {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    padding: "1px 8px",
    border: "1px solid var(--sat-layout-border, #334155)",
    borderRadius: "999px",
    backgroundColor: "var(--sat-surface-2, #0f172a)",
    color: "var(--sat-text-muted, #94a3b8)",
    fontSize: "0.8em",
    lineHeight: "1.5",
    verticalAlign: "baseline",
    cursor: "pointer",
    whiteSpace: "nowrap",
    maxWidth: "100%",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  [`.${REMOTE_IMAGE_CLASS}:hover`]: {
    backgroundColor: "var(--sat-surface-3, #1e293b)",
    color: "var(--sat-text-primary, #e2e8f0)",
  },
  [`.${REMOTE_IMAGE_CLASS}.is-busy`]: {
    opacity: "0.7",
    cursor: "progress",
  },
  [`.${REMOTE_IMAGE_CLASS} .cm-remote-image-action`]: {
    color: "var(--sat-accent-primary, #3b82f6)",
    fontWeight: "600",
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
  constructor(private readonly target: string) {
    super();
  }

  toDOM(): HTMLElement {
    return createEmbedChip(this.target);
  }

  /** Two widgets are equal if they display the same target. */
  eq(other: EmbedChipWidget): boolean {
    return this.target === other.target;
  }
}

/**
 * Handles a `WikiLink` node that is an embed (`![[target]]`): replaces the
 * whole span with real media in every caret state (ADR-027 part C — live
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

  const inRawMode = isEmbedInRawMode(ctx.state, embed.from, embed.to);
  if (inRawMode) return true;

  if (isHtmlWidgetTarget(embed.target)) {
    // Cursor-aware reveal: raw source while the caret is on the embed's line,
    // the card off it (html-block widget behaviour). `resolveAsset` is never
    // consulted — it refuses `.html` by design.
    const onActiveLine = ctx.activeLine
      ? embed.from >= ctx.activeLine.from && embed.to <= ctx.activeLine.to
      : false;
    if (onActiveLine) return true;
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

  const resolveAsset = ctx.state.facet(resolveAssetFacet);
  const url = resolveAsset?.(embed.target);
  if (url) {
    collector.addReplace(
      embed.from,
      embed.to,
      buildEmbedWidget(url, embed.target, embed.from, embed.to, true, {
        width: embed.width,
        height: embed.height,
        alt: embed.alt,
      }),
    );
    return true;
  }

  const onActiveLine = ctx.activeLine
    ? embed.from >= ctx.activeLine.from && embed.to <= ctx.activeLine.to
    : false;
  if (onActiveLine) return true;

  collector.addReplace(embed.from, embed.to, new EmbedChipWidget(embed.target));
  return true;
}

const WEB_URL_RE = /^(https?:\/\/|data:|asset:\/\/|file:\/\/)/;
const REMOTE_URL_RE = /^https?:\/\//i;

/** The URL's host, or the URL itself when it does not parse (never throws). */
function remoteHost(url: string): string {
  try {
    return new URL(url).hostname || url;
  } catch {
    return url;
  }
}

/** `![[path|alt]]`, dropping characters the embed grammar cannot carry. */
function remoteEmbedMarkdown(path: string, alt: string): string {
  const caption = alt.replace(/[|\]]/g, "").trim();
  return caption ? `![[${path}|${caption}]]` : `![[${path}]]`;
}

/**
 * A remote image the note references but the renderer must not load: the
 * production `img-src` has no `https:`, so `<img src="https://…">` is blocked.
 * The chip shows the host and one explicit action that asks the host to fetch
 * the image into the vault (allowlisted hosts only) and rewrites the Markdown
 * to the vault embed — no render-time egress.
 */
class RemoteImageChipWidget extends WidgetType {
  constructor(
    private readonly url: string,
    private readonly alt: string,
    private readonly from: number,
    private readonly to: number,
  ) {
    super();
  }

  eq(other: RemoteImageChipWidget): boolean {
    return (
      this.url === other.url &&
      this.alt === other.alt &&
      this.from === other.from &&
      this.to === other.to
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const host = remoteHost(this.url);
    const el = document.createElement("span");
    el.className = REMOTE_IMAGE_CLASS;
    el.setAttribute("role", "button");
    el.tabIndex = 0;
    el.title = `${this.url} — remote images are not loaded in place`;

    const icon = document.createElement("span");
    icon.textContent = "🖼";
    el.appendChild(icon);

    const label = document.createElement("span");
    label.textContent = host;
    el.appendChild(label);

    const action = document.createElement("span");
    action.className = "cm-remote-image-action";
    action.textContent = "Save";
    el.appendChild(action);

    let busy = false;
    const fail = (text: string) => {
      busy = false;
      el.classList.remove("is-busy");
      action.textContent = text;
    };
    const run = () => {
      if (busy) return;
      const save = view.state.facet(materializeRemoteImageFacet);
      if (!save) {
        fail("Unavailable");
        return;
      }
      busy = true;
      el.classList.add("is-busy");
      action.textContent = "Saving…";
      void save(this.url, this.alt)
        .then((path) => {
          if (!path) {
            fail("Host not allowed");
            el.title = `${this.url} — this host is not on the paste media allowlist`;
            return;
          }
          view.dispatch({
            changes: {
              from: this.from,
              to: this.to,
              insert: remoteEmbedMarkdown(path, this.alt),
            },
            userEvent: "paste.remote-image",
          });
        })
        .catch(() => fail("Save failed"));
    };

    el.addEventListener("click", (event) => {
      event.preventDefault();
      run();
    });
    el.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      run();
    });
    return el;
  }
}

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
  const match = fullText.match(
    /^!\[([\s\S]*?)\]\((\S+?)(?:\s+["']([\s\S]*?)["'])?\)$/,
  );
  if (!match) return false;

  if (ctx.state.facet(renderModeFacet) === "reading") return true;

  const inRawMode = isEmbedInRawMode(ctx.state, node.from, node.to);
  if (inRawMode) return true;

  const rawAlt = match[1];
  const target = match[2];
  const dimensions = parseEmbedDimensions(rawAlt);

  // A remote image is never loaded in place: the production CSP has no
  // `https:` in `img-src`, so the honest surface is a chip whose one action
  // materializes the bytes through the host's allowlisted fetch.
  if (REMOTE_URL_RE.test(target)) {
    rebuildStats.widgets += 1;
    collector.addReplace(
      node.from,
      node.to,
      new RemoteImageChipWidget(
        target,
        dimensions?.alt ?? rawAlt,
        node.from,
        node.to,
      ),
    );
    return true;
  }

  const resolveAsset = ctx.state.facet(resolveAssetFacet);
  const url =
    resolveAsset?.(target) ?? (WEB_URL_RE.test(target) ? target : null);
  if (url) {
    rebuildStats.widgets += 1;
    collector.addReplace(
      node.from,
      node.to,
      buildEmbedWidget(url, target, node.from, node.to, true, dimensions),
    );
    return true;
  }

  const onActiveLine = ctx.activeLine
    ? node.from >= ctx.activeLine.from && node.to <= ctx.activeLine.to
    : false;
  if (onActiveLine) return true;

  collector.addReplace(node.from, node.to, new EmbedChipWidget(target));
  return true;
}
