import type { SyntaxNode } from "@lezer/common";
import type { InlineRenderOptions } from "./context";
import { renderMath } from "../math/engine";
import { parseInlineFragment } from "./fragment";
import { renderMarkdownImage, renderWikiLink } from "./media";

/**
 * The static inline renderer: the ONLY markdown→DOM path outside the CM
 * decoration pipeline. It walks the same Lezer tree, so a construct renders
 * here exactly when the grammar produces a node for it.
 *
 * Scope is inline-only containers (table cells). Block constructs are not
 * accepted by `parseInlineFragment` and stay literal text.
 */

/** Delimiter tokens consumed by their parent construct. */
const SKIPPED: Record<string, true> = {
  LinkMark: true,
  CodeMark: true,
  EmphasisMark: true,
  HighlightMark: true,
  StrikethroughMark: true,
  WikiLinkMark: true,
  InlineMathMark: true,
  BlockMathMark: true,
  FootnoteMark: true,
  HeaderMark: true,
  QuoteMark: true,
  ListMark: true,
  TaskMarker: true,
};

const warned = new Set<string>();

function noteUnhandled(name: string, options: InlineRenderOptions): void {
  options.unhandled?.add(name);
  if (import.meta.env.DEV && !warned.has(name)) {
    warned.add(name);
    console.warn(`[markdown] unhandled inline node: ${name}`);
  }
}

function appendText(parent: Node, text: string): void {
  if (text) parent.appendChild(document.createTextNode(text));
}

function element(tag: string, className?: string): HTMLElement {
  const el = document.createElement(tag);
  if (className) el.className = className;
  return el;
}

/** Render `text` as one inline fragment (a table cell's content). */
export function renderInlineText(
  text: string,
  options: InlineRenderOptions = {},
): DocumentFragment {
  const fragment = document.createDocumentFragment();
  const parsed = parseInlineFragment(text);
  if (!parsed) {
    appendText(fragment, text);
    return fragment;
  }
  if (parsed.node.name === "Paragraph") {
    appendChildren(parsed.node, text, fragment, options);
  } else {
    appendNode(parsed.node, text, fragment, options);
  }
  return fragment;
}

function appendChildren(
  node: SyntaxNode,
  source: string,
  parent: Node,
  options: InlineRenderOptions,
): void {
  // Lezer omits `Text` nodes for plain paragraph runs — the source between
  // child nodes is the text. Track the gap explicitly.
  let pos = node.from;
  let child = node.firstChild;
  while (child) {
    if (child.from > pos) appendText(parent, source.slice(pos, child.from));

    // `![[target]]` = EmbedMark + WikiLink; render as one media element.
    if (child.name === "EmbedMark" && child.nextSibling?.name === "WikiLink") {
      const wiki = child.nextSibling;
      parent.appendChild(
        renderWikiLink(source.slice(wiki.from, wiki.to), true, options),
      );
      pos = wiki.to;
      child = wiki.nextSibling;
      continue;
    }

    appendNode(child, source, parent, options);
    pos = child.to;
    child = child.nextSibling;
  }
  if (pos < node.to) appendText(parent, source.slice(pos, node.to));
}

function appendNode(
  node: SyntaxNode,
  source: string,
  parent: Node,
  options: InlineRenderOptions,
): void {
  const name = node.name;
  const text = source.slice(node.from, node.to);

  switch (name) {
    case "Text": {
      appendText(parent, text);
      return;
    }
    case "Escape": {
      appendText(parent, text.slice(1));
      return;
    }
    case "StrongEmphasis": {
      const el = element("strong");
      appendChildren(node, source, el, options);
      parent.appendChild(el);
      return;
    }
    case "Emphasis": {
      const el = element("em");
      appendChildren(node, source, el, options);
      parent.appendChild(el);
      return;
    }
    case "Strikethrough": {
      const el = element("s");
      appendChildren(node, source, el, options);
      parent.appendChild(el);
      return;
    }
    case "Highlight": {
      const el = element("mark", "cm-highlight");
      appendChildren(node, source, el, options);
      parent.appendChild(el);
      return;
    }
    case "InlineCode": {
      const el = element("code");
      el.textContent = text.replace(/^`+/, "").replace(/`+$/, "");
      parent.appendChild(el);
      return;
    }
    case "WikiLink": {
      parent.appendChild(renderWikiLink(text, false, options));
      return;
    }
    case "EmbedMark": {
      appendText(parent, text);
      return;
    }
    case "Link": {
      // The URL is a parsed child, not a regex capture: balanced parentheses
      // inside the URL (`…/Rust_(programming_language)`) stay intact.
      const urlNode = node.getChild("URL");
      const href = urlNode ? source.slice(urlNode.from, urlNode.to) : null;
      const labelMatch = /^\[([^\]]*)\]/.exec(text);
      const anchor = element("a", "cm-link");
      // Label content is markdown too (`[**bold**](url)`): run it through the
      // same inline renderer rather than flattening it to text.
      anchor.appendChild(renderInlineText(labelMatch?.[1] ?? text, options));
      if (href) {
        anchor.setAttribute("href", href);
        anchor.setAttribute("rel", "noopener noreferrer");
      }
      parent.appendChild(anchor);
      return;
    }
    case "Image": {
      parent.appendChild(renderMarkdownImage(text, options));
      return;
    }
    case "InlineMath": {
      const latex = text.slice(1, -1).trim();
      if (latex) parent.appendChild(renderMath(latex, false));
      else appendText(parent, text);
      return;
    }
    case "BlockMath": {
      // A cell is inline-only: display math renders inline rather than as a
      // block-level <div> inside a <td>.
      const latex = text
        .replace(/^\$\$\s*/, "")
        .replace(/\s*\$\$$/, "")
        .trim();
      if (latex) parent.appendChild(renderMath(latex, false));
      else appendText(parent, text);
      return;
    }
    case "FootnoteRef": {
      const id = text.slice(2, -1).trim();
      const sup = element("sup", "cm-footnote-ref");
      sup.setAttribute("data-footnote", id);
      sup.textContent = id;
      parent.appendChild(sup);
      return;
    }
    case "HardBreak": {
      parent.appendChild(document.createElement("br"));
      return;
    }
    case "HTMLTag":
    case "Entity":
    case "URL":
    case "BlockId": {
      appendText(parent, text);
      return;
    }
    default: {
      if (SKIPPED[name]) return;
      if (node.firstChild) {
        appendChildren(node, source, parent, options);
        return;
      }
      noteUnhandled(name, options);
      appendText(parent, text);
    }
  }
}
