import { syntaxTree } from "@codemirror/language";
import { findSubpathOffset } from "../preview/subpath";
import type { EditorState } from "@codemirror/state";
import { EditorView, hoverTooltip } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import type { SyntaxNodeRef } from "@lezer/common";
import type { InlineContext, MarkdownConfig } from "@lezer/markdown";

/** Syntax node for the `!` prefix of an `![[embed]]` (sibling of its `WikiLink`). */
export const EMBED_MARK = "EmbedMark";

/**
 * Extends the Lezer Markdown parser to recognize [[WikiLinks]] and `![[Embeds]]`.
 * It defines three nodes:
 * 1. `WikiLink`: The parent node containing the entire link (e.g., `[[My Note]]`).
 * 2. `WikiLinkMark`: The syntax tokens (i.e., `[[` and `]]`).
 * 3. `EmbedMark`: The `!` prefix on `![[embed]]`, emitted as the sibling
 *    immediately before the `WikiLink` node.
 *
 * Why an explicit `![[` parser (ADR-026): the built-in `Image` parser swallows
 * `![` before the `WikiLink` (before: "Link") parser ever runs, so embeds never
 * produced a `WikiLink` node and `scanEmbedWikiLinks` found nothing. Matching
 * `![[` in a parser registered `before: "Image"` keeps `![alt](url)` images on
 * the `Image` path while making `![[target]]` a first-class link node.
 */
export const wikiLinkExtension: MarkdownConfig = {
  defineNodes: [
    { name: "WikiLink", style: t.link },
    { name: "WikiLinkMark", style: t.processingInstruction },
    { name: EMBED_MARK, style: t.processingInstruction },
  ],
  parseInline: [
    {
      name: "WikiLink",
      parse(cx: InlineContext, next: number, pos: number): number {
        // Check for `[[` (91 is '[')
        if (next === 91 && cx.char(pos + 1) === 91) {
          // Scan ahead looking for `]]` (93 is ']')
          for (let i = pos + 2; i < cx.end; i++) {
            if (cx.char(i) === 93 && cx.char(i + 1) === 93) {
              return cx.addElement(
                cx.elt("WikiLink", pos, i + 2, [
                  cx.elt("WikiLinkMark", pos, pos + 2), // The opening `[[`
                  // Note: The text in between is automatically parsed as the content of the WikiLink
                  cx.elt("WikiLinkMark", i, i + 2), // The closing `]]`
                ]),
              );
            }
            // Stop parsing if we hit a newline (wikilinks are single-line)
            if (cx.char(i) === 10) {
              break;
            }
          }
        }
        return -1;
      },
      before: "Link", // Run before the standard Markdown link parser
    },
    {
      // `![[embed]]` — registered before `Image` so the built-in image parser
      // can't swallow the `!` and hide the wiki link (ADR-026).
      name: "WikilinkEmbed",
      before: "Image",
      parse(cx: InlineContext, next: number, pos: number): number {
        // '!'
        if (next !== 33) return -1;
        // Must be followed by `[[`
        if (cx.char(pos + 1) !== 91 || cx.char(pos + 2) !== 91) return -1;
        for (let i = pos + 3; i < cx.end; i++) {
          if (cx.char(i) === 93 && cx.char(i + 1) === 93) {
            // `!` is its own node; the WikiLink node spans `[[target]]` so the
            // existing scan (WikiLink preceded by `!`) keeps working unchanged.
            cx.addElement(cx.elt(EMBED_MARK, pos, pos + 1));
            return cx.addElement(
              cx.elt("WikiLink", pos + 1, i + 2, [
                cx.elt("WikiLinkMark", pos + 1, pos + 3), // The opening `[[`
                cx.elt("WikiLinkMark", i, i + 2), // The closing `]]`
              ]),
            );
          }
          // Stop parsing if we hit a newline (embeds are single-line)
          if (cx.char(i) === 10) {
            break;
          }
        }
        return -1;
      },
    },
  ],
};

/**
 * Normalize a wikilink's inner text to its lookup target: strips an alias
 * (`Note|Alias` → `Note`) and a section fragment (`Note#Section` → `Note`),
 * then trims. Mirrors `embedTargetFromWikiLink` so clicking a link and
 * resolving an embed yield the same target. Returns null when empty.
 */
export interface WikiLinkTarget {
  /** Note path/name; empty for a same-note `[[#Heading]]` link. */
  path: string;
  /** `#Heading` or `#^block-id` part, without the leading `#`. */
  subpath?: string;
}

export function parseWikiLinkTarget(inner: string): WikiLinkTarget | null {
  const noAlias = inner.split("|")[0];
  const hash = noAlias.indexOf("#");
  const path = (hash >= 0 ? noAlias.slice(0, hash) : noAlias).trim();
  const subpath = hash >= 0 ? noAlias.slice(hash + 1).trim() : "";
  if (!path && !subpath) return null;
  return { path, ...(subpath ? { subpath } : {}) };
}

export function normalizeWikiLinkTarget(inner: string): string | null {
  return parseWikiLinkTarget(inner)?.path || null;
}

/**
 * Lookup target of a `WikiLink` node from its syntax span — the canonical
 * bracket-slicing: `node.from + 2 .. node.to - 2` drops `[[`/`]]` without
 * touching the document (reading-mode clicks must not pass the brackets to
 * `onOpenLink`). Null for non-WikiLink or malformed nodes.
 */
export function wikiLinkTargetFromNode(
  state: EditorState,
  node: SyntaxNodeRef,
): WikiLinkTarget | null {
  if (node.name !== "WikiLink" && node.type.name !== "WikiLink") return null;
  return parseWikiLinkTarget(
    state.doc.sliceString(node.from + 2, node.to - 2),
  );
}

export function targetFromWikiLinkNode(
  state: EditorState,
  node: SyntaxNodeRef,
): string | null {
  if (node.name !== "WikiLink") return null;
  if (node.from + 2 > node.to - 2) return null;
  return normalizeWikiLinkTarget(
    state.doc.sliceString(node.from + 2, node.to - 2),
  );
}

/**
 * Adds an event listener to the editor that detects clicks on WikiLinks.
 * When a user clicks a WikiLink, it extracts the note name and calls `onOpenLink`.
 */
export function clickableLinksPlugin(
  onOpenLink?: (
    link: string,
    options?: { split?: boolean; subpath?: string },
  ) => void,
) {
  return EditorView.domEventHandlers({
    click(event, view) {
      if (!onOpenLink) return false;

      // Navigation requires primary click with collapsed selection (detail > 1 is double-click)
      if (event.button !== 0) return false;
      if (!view.state.selection.main.empty || event.detail > 1) return false;

      const target = event.target as HTMLElement | null;
      if (!target) return false;
      if (target.closest?.("video, audio, input, textarea")) return false;

      const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
      if (pos === null) return false;

      const tree = syntaxTree(view.state);
      // Resolve the innermost specific node at the click position
      let node = tree.resolveInner(pos, 1);

      // If we clicked exactly on the text inside the link, the node might be the parent WikiLink
      if (node.name !== "WikiLink" && node.parent?.name === "WikiLink") {
        node = node.parent;
      }

      if (node.name === "WikiLink") {
        const isModifier = event.ctrlKey || event.metaKey;
        const isRendered = Boolean(target.closest?.(".cm-live-wikilink"));

        // Live Preview link navigation (Obsidian parity):
        // - Rendered link (hidden brackets): plain click navigates, modifier navigates in split.
        // - Raw link (caret inside, brackets visible): plain click allows caret positioning for editing;
        //   Ctrl/Cmd+Click navigates.
        if (!isRendered && !isModifier) {
          return false;
        }

        // Slice the `[[`/`]]` off via the syntax span
        let parsed = wikiLinkTargetFromNode(view.state, node);
        if (!parsed) {
          const raw = target.textContent ?? "";
          parsed = parseWikiLinkTarget(
            raw.replace(/^\[\[/, "").replace(/\]\]$/, ""),
          );
        }
        if (!parsed) return false;

        if (!parsed.path) {
          // Same-note `[[#Heading]]` / `[[#^block]]`: scroll locally.
          const offset = findSubpathOffset(view.state, parsed.subpath ?? "");
          if (offset === null) return false;
          view.dispatch({
            selection: { anchor: offset },
            effects: EditorView.scrollIntoView(offset, { y: "start" }),
          });
        } else {
          onOpenLink(parsed.path, {
            split: isModifier,
            subpath: parsed.subpath,
          });
        }
        // Prevent default cursor movement if we are actually navigating
        event.preventDefault();
        return true;
      }

      return false;
    },
  });
}

/**
 * Renders an inline popover tooltip preview when hovering over a [[WikiLink]].
 */
export function wikilinkHoverTooltip(
  fetchPreviewText?: (target: string) => Promise<string | null>,
  renderPreview?: (
    target: string,
    container: HTMLElement,
  ) => void | (() => void),
) {
  return hoverTooltip((view, pos) => {
    const tree = syntaxTree(view.state);
    let node = tree.resolveInner(pos, 1);
    if (node.name !== "WikiLink" && node.parent?.name === "WikiLink") {
      node = node.parent;
    }
    if (node.name !== "WikiLink") return null;

    const target = targetFromWikiLinkNode(view.state, node);
    if (!target) return null;

    return {
      pos: node.from,
      end: node.to,
      above: true,
      create() {
        const dom = document.createElement("div");
        dom.className = "cm-wikilink-preview-tooltip";
        const header = document.createElement("div");
        header.className = "cm-wikilink-preview-header";
        header.textContent = `[[${target}]]`;
        const body = document.createElement("div");
        body.className = "cm-wikilink-preview-body";
        body.textContent = "Loading preview…";
        dom.replaceChildren(header, body);

        let cleanup: (() => void) | undefined;
        if (renderPreview) {
          body.textContent = "";
          cleanup = renderPreview(target, body) ?? undefined;
        } else if (fetchPreviewText) {
          void fetchPreviewText(target).then((text) => {
            const bodyEl = dom.querySelector(".cm-wikilink-preview-body");
            if (bodyEl) {
              if (text && text.trim().length > 0) {
                const preview = text.slice(0, 300);
                bodyEl.textContent = preview + (text.length > 300 ? "…" : "");
              } else {
                bodyEl.textContent = "Note empty or not found";
              }
            }
          });
        } else {
          const bodyEl = dom.querySelector(".cm-wikilink-preview-body");
          if (bodyEl) bodyEl.textContent = target;
        }

        return { dom, destroy: () => cleanup?.() };
      },
    };
  });
}
