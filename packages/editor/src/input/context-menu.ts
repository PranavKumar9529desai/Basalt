import { tableNodeAt } from "../tables/navigation";
import { parseWikiLinkTarget } from "../syntax/wiki-target";
import { isPositionSpellcheckExcluded } from "../syntax/spellcheck-exclusions";
import { spellcheckEnabledFacet, spellcheckLookupFacet } from "../facets";
import { renderModeFacet } from "../preview/render-mode";
import { findHighlightNode, highlightColorAt } from "./formatting";
import type { HighlightColorId } from "../pure/highlight-colors";
import { blockTypeAt, type BlockType } from "./formatting-block";
import { Facet, type Extension } from "@codemirror/state";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";

export interface ContextMenuLinkTarget {
  type: "wikilink" | "markdown" | "external";
  text: string;
  target: string;
  subpath?: string;
}

export interface ContextMenuMediaTarget {
  target: string;
  url: string;
}

/** A selectable embed under the pointer: the source span its actions rewrite. */
export interface ContextMenuEmbedTarget {
  /** Absolute span of the embed source, delimiters included. */
  from: number;
  to: number;
  /** Present when the widget is rendered media. */
  kind?: "image" | "audio" | "video" | "pdf";
  /** Source with the size suffix removed; present only when resettable. */
  resetText?: string;
}

export interface ContextMenuSpellingTarget {
  word: string;
  from: number;
  to: number;
  suggestions: string[];
}

/**
 * Data needed to render and position the custom context menu.
 */
export interface ContextMenuState {
  x: number;
  y: number;
  pos: number;
  selection: {
    from: number;
    to: number;
    text: string;
    isWord: boolean;
    hasSelection: boolean;
  };
  link: ContextMenuLinkTarget | null;
  media?: ContextMenuMediaTarget | null;
  embed?: ContextMenuEmbedTarget | null;
  /** True when the cursor is inside a markdown table (for table submenu). */
  inTable: boolean;
  /** Selection text, or the word under the caret; empty when neither. */
  searchQuery: string;
  /** True when the cursor is inside a code block. */
  inCodeBlock: boolean;
  /** Block under the caret, for Paragraph check marks. */
  blockType: BlockType;
  /** Highlight colour at the caret, or null when not inside a highlight. */
  highlightColor: HighlightColorId | null;
  /** True when the editor is read-only or in reading mode. */
  isReadOnly: boolean;
  /** Spelling suggestions when right-clicking a misspelled prose word. */
  spelling?: ContextMenuSpellingTarget | null;
}

/**
 * Returns true if client coordinates fall within the geometric bounding box
 * of an active selection or match its character offset range.
 */
export function isPointInsideSelection(
  view: EditorView,
  clientX: number,
  clientY: number,
  tolerance = 4,
): boolean {
  const { from, to } = view.state.selection.main;
  if (from >= to) return false;

  // 1. Geometric check against rendered selection rectangles
  if (typeof view.dom?.querySelectorAll === "function") {
    const selectionBoxes = view.dom.querySelectorAll<HTMLElement>(
      ".cm-selectionBackground",
    );
    if (selectionBoxes.length > 0) {
      for (const box of selectionBoxes) {
        const rect = box.getBoundingClientRect();
        if (
          clientX >= rect.left - tolerance &&
          clientX <= rect.right + tolerance &&
          clientY >= rect.top - tolerance &&
          clientY <= rect.bottom + tolerance
        ) {
          return true;
        }
      }
    }
  }

  // 2. Character offset projection check fallback
  const clickPos = view.posAtCoords({ x: clientX, y: clientY });
  if (clickPos !== null) {
    return view.state.selection.ranges.some(
      (r) => clickPos >= r.from && clickPos <= r.to,
    );
  }

  return false;
}

/**
 * Reconciles selection on right-click: if clicking outside active selection,
 * moves the caret to the clicked coordinate.
 */
export function reconcileSelection(
  view: EditorView,
  clientX: number,
  clientY: number,
): void {
  const { from, to } = view.state.selection.main;
  const hasSelection = from < to;

  if (hasSelection && isPointInsideSelection(view, clientX, clientY)) {
    return;
  }

  const clickPos = view.posAtCoords({ x: clientX, y: clientY });
  if (clickPos !== null) {
    view.dispatch({
      selection: { anchor: clickPos },
      scrollIntoView: false,
    });
  }
}

/**
 * What the menu searches for: the selection, else the word under the caret.
 */
export function searchQueryAt(
  view: EditorView,
  pos = view.state.selection.main.head,
): string {
  const { from, to } = view.state.selection.main;
  if (from < to) return view.state.sliceDoc(from, to).trim();
  const word = view.state.wordAt(pos);
  return word ? view.state.sliceDoc(word.from, word.to).trim() : "";
}

/**
 * Extracts contextual menu state at given coordinates and target element.
 */
export function extractContextMenuState(
  view: EditorView,
  clientX: number,
  clientY: number,
  domTarget: HTMLElement | null = null,
): ContextMenuState {
  const clickPos = view.posAtCoords({ x: clientX, y: clientY });
  const { from, to } = view.state.selection.main;
  const hasSelection = from < to;
  const activePos = clickPos ?? view.state.selection.main.head;
  const selectedText = hasSelection ? view.state.sliceDoc(from, to) : "";

  // Syntax inspection via Lezer AST
  const tree =
    ensureSyntaxTree(view.state, activePos, 25) ?? syntaxTree(view.state);
  let link: ContextMenuLinkTarget | null = null;
  let inCodeBlock = false;

  if (tree) {
    let node: SyntaxNode | null = tree.resolveInner(activePos, 1);
    while (node) {
      if (node.name === "WikiLink") {
        const rawInner = view.state.sliceDoc(node.from + 2, node.to - 2);
        const parsed = parseWikiLinkTarget(rawInner);
        if (parsed) {
          link = {
            type: "wikilink",
            text: view.state.sliceDoc(node.from, node.to),
            target: parsed.path,
            subpath: parsed.subpath,
          };
        }
        break;
      }
      if (node.name === "Link") {
        const urlNode = node.getChild("URL");
        const url = urlNode
          ? view.state.sliceDoc(urlNode.from, urlNode.to)
          : "";
        link = {
          type: "markdown",
          text: view.state.sliceDoc(node.from, node.to),
          target: url,
        };
        break;
      }
      if (node.name === "URL" || node.name === "Autolink") {
        let p: SyntaxNode | null = node.parent;
        while (p && p.name !== "Link") {
          p = p.parent;
        }
        if (p && p.name === "Link") {
          node = p;
          continue;
        }
        const url = view.state.sliceDoc(node.from, node.to);
        link = {
          type: "external",
          text: url,
          target: url,
        };
        break;
      }
      if (
        node.name === "FencedCode" ||
        node.name === "CodeBlock" ||
        node.name === "InlineCode"
      ) {
        inCodeBlock = true;
      }
      node = node.parent;
    }
  }

  // DOM fallback for rendered widgets (e.g. live preview chips, table links, anchors)
  if (!link && domTarget) {
    const wikiSpan = domTarget.closest?.(".cm-live-wikilink");
    if (wikiSpan) {
      const raw = (wikiSpan.textContent ?? "")
        .replace(/^\[\[/, "")
        .replace(/\]\]$/, "");
      const parsed = parseWikiLinkTarget(raw);
      if (parsed) {
        link = {
          type: "wikilink",
          text: wikiSpan.textContent ?? "",
          target: parsed.path,
          subpath: parsed.subpath,
        };
      }
    } else {
      const anchor = domTarget.closest?.("a");
      if (anchor) {
        const href = anchor.getAttribute("href") || "";
        const text = anchor.textContent ?? "";
        link = {
          type: href.startsWith("http") ? "external" : "markdown",
          text,
          target: href,
        };
      }
    }
  }
  let media: ContextMenuMediaTarget | null = null;
  const embedEl = domTarget?.closest<HTMLElement>(".cm-embed-media, .cm-table-media");
  if (embedEl) {
    const img = embedEl.matches("img") ? (embedEl as HTMLImageElement) : embedEl.querySelector("img");
    const mediaUrl = embedEl.dataset.embedUrl || img?.src || "";
    const mediaTarget = embedEl.dataset.embedTarget || img?.alt || embedEl.getAttribute("data-name") || "";
    if (mediaUrl || mediaTarget) {
      media = {
        url: mediaUrl,
        target: mediaTarget,
      };
    }
  }


  const inTable =
    Boolean(domTarget?.closest?.(".cm-table-block")) ||
    tableNodeAt(view.state, activePos) !== null;

  const isReadOnly =
    Boolean(view.state.readOnly) ||
    !view.state.facet(EditorView.editable) ||
    view.state.facet(renderModeFacet) === "reading";

  let spelling: ContextMenuSpellingTarget | null = null;
  const spellcheckEnabled = view.state.facet(spellcheckEnabledFacet);
  const spellcheckLookup = view.state.facet(spellcheckLookupFacet);
  if (!isReadOnly && spellcheckEnabled && spellcheckLookup) {
    let wordRange =
      hasSelection && !/\s/.test(selectedText)
        ? { from, to }
        : view.state.wordAt(activePos);
    if (wordRange && hasSelection && !/\s/.test(selectedText)) {
      const raw = view.state.sliceDoc(wordRange.from, wordRange.to);
      const lead = raw.match(/^[^\p{L}\p{N}'’-]+/u)?.[0].length ?? 0;
      const trail = raw.match(/[^\p{L}\p{N}'’-]+$/u)?.[0].length ?? 0;
      wordRange = { from: wordRange.from + lead, to: wordRange.to - trail };
    }
    if (wordRange && wordRange.from < wordRange.to) {
      const word = view.state.sliceDoc(wordRange.from, wordRange.to);
      if (
        /\p{L}/u.test(word) &&
        !isPositionSpellcheckExcluded(view.state, wordRange.from) &&
        !isPositionSpellcheckExcluded(view.state, wordRange.to - 1) &&
        spellcheckLookup.isWordMisspelled(word)
      ) {
        spelling = {
          word,
          from: wordRange.from,
          to: wordRange.to,
          suggestions: spellcheckLookup.getWordSuggestions(word).slice(0, 5),
        };
      }
    }
  }

  return {
    x: clientX,
    y: clientY,
    pos: activePos,
    selection: {
      from,
      to,
      text: selectedText,
      isWord: hasSelection ? !selectedText.includes(" ") : false,
      hasSelection,
    },
    link,
    media,
    embed: null,
    inTable,
    searchQuery: searchQueryAt(view, activePos),
    inCodeBlock,
    blockType: blockTypeAt(view.state, activePos),
    highlightColor: findHighlightNode(view.state, activePos)
      ? highlightColorAt(view.state, activePos)
      : null,
    isReadOnly,
    spelling,
  };
}

/** The menu callback, reachable from widgets whose `ignoreEvent` keeps the
 *  native contextmenu out of the editor's DOM handlers. */
export const openContextMenuFacet = Facet.define<
  (state: ContextMenuState) => void,
  ((state: ContextMenuState) => void) | undefined
>({ combine: (values) => values[values.length - 1] });

/**
 * Hook-like function to create a context menu extension.
 * @param onContextMenu Callback called when a right-click occurs.
 */
export function contextMenuExtension(
  onContextMenu: (state: ContextMenuState) => void,
): Extension {
  return [
    openContextMenuFacet.of(onContextMenu),
    EditorView.domEventHandlers({
      contextmenu: (event, view) => {
        event.preventDefault();
        reconcileSelection(view, event.clientX, event.clientY);
        onContextMenu(
          extractContextMenuState(
            view,
            event.clientX,
            event.clientY,
            event.target as HTMLElement | null,
          ),
        );
        return true;
      },
    }),
  ];
}
