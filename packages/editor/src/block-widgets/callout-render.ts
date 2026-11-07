import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import type { Parser, SyntaxNodeRef } from "@lezer/common";
import { createBasaltGrammar } from "../syntax/registry";
import type { LinkTargetKind } from "../facets";
import { renderMath } from "./math-widget";

let cachedParser: Parser | null = null;

function getCalloutParser(): Parser {
  if (!cachedParser) {
    cachedParser = markdown({
      base: markdownLanguage,
      extensions: createBasaltGrammar(),
    }).language.parser;
  }
  return cachedParser;
}

function renderInlineChildren(
  node: SyntaxNodeRef,
  text: string,
  parentEl: HTMLElement,
  onLinkClick?: (target: string) => void,
  resolveKind?: (target: string) => LinkTargetKind,
): void {
  let curPos = node.from;
  let child = node.node.firstChild;

  while (child) {
    if (child.from > curPos) {
      parentEl.appendChild(
        document.createTextNode(text.slice(curPos, child.from)),
      );
    }

    const name = child.name;
    const childText = text.slice(child.from, child.to);

    switch (name) {
      case "InlineMath": {
        // Strip $ delimiters
        const mathContent = childText.replace(/^\$|\$$/g, "");
        const mathEl = renderMath(mathContent, false);
        parentEl.appendChild(mathEl);
        break;
      }
      case "StrongEmphasis": {
        const strong = document.createElement("strong");
        renderInlineChildren(child, text, strong, onLinkClick, resolveKind);
        parentEl.appendChild(strong);
        break;
      }
      case "Emphasis": {
        const em = document.createElement("em");
        renderInlineChildren(child, text, em, onLinkClick, resolveKind);
        parentEl.appendChild(em);
        break;
      }
      case "Strikethrough": {
        const s = document.createElement("s");
        renderInlineChildren(child, text, s, onLinkClick, resolveKind);
        parentEl.appendChild(s);
        break;
      }
      case "Highlight": {
        const mark = document.createElement("mark");
        mark.className = "cm-highlight";
        renderInlineChildren(child, text, mark, onLinkClick, resolveKind);
        parentEl.appendChild(mark);
        break;
      }
      case "InlineCode": {
        const code = document.createElement("code");
        // Strip backticks
        code.textContent = childText.replace(/^`+|`+$/g, "");
        parentEl.appendChild(code);
        break;
      }
      case "WikiLink": {
        const link = document.createElement("span");
        const inner = childText.replace(/^\[\[|\]\]$/g, "");
        const pipeIdx = inner.indexOf("|");
        const target = pipeIdx >= 0 ? inner.slice(0, pipeIdx) : inner;
        const label = pipeIdx >= 0 ? inner.slice(pipeIdx + 1) : inner;
        // Same folder-link distinction as live preview — the resolver is the
        // host's link-identity table, never a trailing-slash guess.
        const kind = resolveKind?.(target.trim());
        link.className =
          kind === "folder"
            ? "cm-wikilink cm-wikilink-folder"
            : "cm-wikilink";
        if (kind && kind !== "unresolved") {
          link.dataset.linkType = kind;
        }
        link.textContent = label;
        link.dataset.target = target;
        if (onLinkClick) {
          link.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            onLinkClick(target);
          });
        }
        parentEl.appendChild(link);
        break;
      }
      case "Link": {
        const a = document.createElement("a");
        a.className = "cm-link";
        // Extract label and URL from [label](url)
        const match = /^\[([^\]]*)\]\(([^)]*)\)/.exec(childText);
        if (match) {
          a.textContent = match[1];
          a.href = match[2];
          a.target = "_blank";
          a.rel = "noopener noreferrer";
        } else {
          a.textContent = childText;
        }
        parentEl.appendChild(a);
        break;
      }
      case "EmphasisMark":
      case "HeaderMark":
      case "QuoteMark":
      case "ListMark":
      case "TaskMarker":
        // Delimiter marks are hidden/omitted in rich rendering
        break;
      default: {
        if (child.firstChild) {
          renderInlineChildren(child, text, parentEl, onLinkClick, resolveKind);
        } else {
          parentEl.appendChild(document.createTextNode(childText));
        }
        break;
      }
    }

    curPos = child.to;
    child = child.nextSibling;
  }

  if (curPos < node.to) {
    parentEl.appendChild(document.createTextNode(text.slice(curPos, node.to)));
  }
}

export function renderCalloutBodyMarkdown(
  bodyText: string,
  onLinkClick?: (target: string) => void,
  resolveKind?: (target: string) => LinkTargetKind,
): HTMLElement {
  const container = document.createElement("div");
  container.className = "callout-content markdown-rendered";

  if (!bodyText.trim()) return container;

  const parser = getCalloutParser();
  const tree = parser.parse(bodyText);

  let curBlock = tree.topNode.firstChild;
  while (curBlock) {
    const blockName = curBlock.name;
    const blockText = bodyText.slice(curBlock.from, curBlock.to);

    switch (blockName) {
      case "ATXHeading1":
      case "ATXHeading2":
      case "ATXHeading3":
      case "ATXHeading4":
      case "ATXHeading5":
      case "ATXHeading6": {
        const level = blockName.slice(-1);
        const headingEl = document.createElement(`h${level}`);
        headingEl.className = `cm-heading cm-heading-${level}`;
        renderInlineChildren(curBlock, bodyText, headingEl, onLinkClick, resolveKind);
        container.appendChild(headingEl);
        break;
      }

      case "BlockMath": {
        const mathContent = blockText.replace(/^\$\$|\$\$$/g, "").trim();
        const mathEl = renderMath(mathContent, true);
        container.appendChild(mathEl);
        break;
      }

      case "Paragraph": {
        const p = document.createElement("p");
        renderInlineChildren(curBlock, bodyText, p, onLinkClick, resolveKind);
        container.appendChild(p);
        break;
      }

      case "BulletList":
      case "OrderedList": {
        const isOrdered = blockName === "OrderedList";
        const listEl = document.createElement(isOrdered ? "ol" : "ul");
        let item = curBlock.firstChild;
        while (item) {
          if (item.name === "ListItem") {
            const li = document.createElement("li");
            const taskNode = item.getChild("Task");
            const marker = taskNode?.getChild("TaskMarker") ?? item.getChild("TaskMarker");
            if (taskNode || marker) {
              const isChecked = marker
                ? /[xX]/.test(bodyText.slice(marker.from, marker.to))
                : false;
              const checkbox = document.createElement("input");
              checkbox.type = "checkbox";
              checkbox.disabled = true;
              checkbox.checked = isChecked;
              checkbox.className = "task-list-item-checkbox";
              li.appendChild(checkbox);
              li.classList.add("task-list-item");
            }
            renderInlineChildren(item, bodyText, li, onLinkClick, resolveKind);
            listEl.appendChild(li);
          }
          item = item.nextSibling;
        }
        container.appendChild(listEl);
        break;
      }

      case "FencedCode":
      case "CodeBlock": {
        const pre = document.createElement("pre");
        const code = document.createElement("code");
        const lines = blockText.split("\n");
        // Strip fence lines (e.g. ```lang and ```)
        if (blockName === "FencedCode" && lines.length >= 2) {
          code.textContent = lines.slice(1, -1).join("\n");
        } else {
          code.textContent = blockText;
        }
        pre.appendChild(code);
        container.appendChild(pre);
        break;
      }

      case "HorizontalRule": {
        container.appendChild(document.createElement("hr"));
        break;
      }

      case "Blockquote": {
        const bq = document.createElement("blockquote");
        renderInlineChildren(curBlock, bodyText, bq, onLinkClick, resolveKind);
        container.appendChild(bq);
        break;
      }

      default: {
        const p = document.createElement("p");
        p.textContent = blockText;
        container.appendChild(p);
        break;
      }
    }

    curBlock = curBlock.nextSibling;
  }

  return container;
}
