import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import type { SyntaxNodeRef } from "@lezer/common";
import type { InlineContext, MarkdownConfig } from "@lezer/markdown";
import { leafModeForEvent, type LeafMode } from "@workspace/utils/pure";
import { isLinkSourceRevealed } from "../preview/link-reveal";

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
export { 
  parseWikiLinkTarget,
  type WikiLinkTarget,
} from "./wiki-target";
import {
  normalizeWikiLinkTarget,
  parseWikiLinkTarget,
  type WikiLinkTarget,
} from "./wiki-target";
import { navigateWikiTarget } from "../preview/wiki-navigation";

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
    options?: { mode?: LeafMode; subpath?: string },
  ) => void,
) {
  const activate = (
    view: EditorView,
    event: MouseEvent,
    mode: LeafMode,
  ): boolean => {
    const target = event.target as HTMLElement | null;
    if (!target) return false;
    if (target.closest?.("video, audio, input, textarea")) return false;

    const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
    if (pos === null) return false;

    const tree = syntaxTree(view.state);
    // Resolve the innermost specific node at the click position.
    let node = tree.resolveInner(pos, 1);
    if (node.name !== "WikiLink" && node.parent?.name === "WikiLink") {
      node = node.parent;
    }
    if (node.name !== "WikiLink") return false;

    // Slice the `[[`/`]]` off via the syntax span.
    let parsed = wikiLinkTargetFromNode(view.state, node);
    if (!parsed) {
      const raw = target.textContent ?? "";
      parsed = parseWikiLinkTarget(
        raw.replace(/^\[\[/, "").replace(/\]\]$/, ""),
      );
    }
    if (!parsed) return false;
    if (!parsed.path && !parsed.subpath) return false;

    if (parsed.path) {
      // Keep the injected opener in charge of note opens; the shared
      // navigator handles same-note subpath jumps.
      onOpenLink?.(parsed.path, { mode, subpath: parsed.subpath });
    } else {
      navigateWikiTarget(view, parsed, mode);
    }
    return true;
  };

  return EditorView.domEventHandlers({
    click(event, view) {
      if (!onOpenLink) return false;

      // Navigation requires the primary button with a collapsed selection
      // (detail > 1 is double-click).
      if (event.button !== 0) return false;
      if (!view.state.selection.main.empty || event.detail > 1) return false;

      const target = event.target as HTMLElement | null;
      if (!target) return false;
      let rendered = Boolean(target.closest?.(".cm-live-wikilink"));
      if (rendered) {
        const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
        if (pos !== null) {
          const tree = syntaxTree(view.state);
          let node = tree.resolveInner(pos, 1);
          if (node.name !== "WikiLink" && node.parent?.name === "WikiLink") {
            node = node.parent;
          }
          if (
            node.name === "WikiLink" &&
            isLinkSourceRevealed(
              view.state,
              view.hasFocus,
              node.from,
              node.to,
            )
          ) {
            rendered = false;
          }
        }
      }
      const mode = leafModeForEvent(event);

      // A raw link (caret inside, brackets visible) keeps plain click for
      // caret placement; Mod-click navigates. A rendered link navigates on
      // every click, with Mod opening a new tab.
      if (!rendered && mode === null) return false;
      if (!activate(view, event, mode ?? "current")) return false;
      event.preventDefault();
      return true;
    },
    auxclick(event, view) {
      if (!onOpenLink || event.button !== 1) return false;
      if (!activate(view, event, "tab")) return false;
      event.preventDefault();
      return true;
    },
  });
}

