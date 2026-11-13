/**
 * SPIKE — single-owner container rendering (not wired into the editor).
 *
 * Proves the Obsidian-style boundary before any production refactor:
 *
 *  1. Container content is derived from the parse tree, once per level.
 *     `QuoteMark` nodes give the exact offset after each line's marker; no
 *     string grammar, no depth/indent reconstruction.
 *  2. The callout is ONE element that owns the card, the header, the body,
 *     and the source chip. Nested content is DOM inside it, not sibling CM
 *     widgets.
 *  3. Leaf rendering reuses the existing engines: `renderInlineText`,
 *     `buildTableElement`, `renderMathHtml`, `sanitizeHtml`, and the real
 *     mermaid widget spec.
 *  4. The chip is the raw-toggle contract: it carries the callout's absolute
 *     source range, so revealing source is a range, not hover geometry.
 *
 * Nested containers recurse: each level projects its own markers from its own
 * parsed text, then re-parses the projected body with the same grammar. This
 * is one parser, entered once per container level — not a second markdown
 * implementation.
 *
 * Known spike limits (deliberate): no lists-in-callout polish, no plugin
 * widgets, no DQL/tasks engine wiring (body is rendered as a placeholder), no
 * source mapping back from rendered clicks. Those are the production contract
 * questions, not parser experiments.
 */
import { EditorState } from "@codemirror/state";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import type { SyntaxNode, Tree } from "@lezer/common";
import { createBasaltGrammar } from "../../src/syntax/registry";
import { CALLOUT_ALIASES, CALLOUT_RE } from "../../src/preview/callout-data";
import { renderInlineText, type InlineRenderHost } from "../../src/markdown";
import { parseMarkdownTable } from "../../src/tables/model";
import { buildTableElement, type TableRenderCallbacks } from "../../src/tables/render";
import { sanitizeHtml } from "../../src/preview/html-sanitize";
import { renderMathHtml } from "../../src/math/engine";
import { mermaidBlockSpec } from "../../src/block-widgets/mermaid-widget";
import type {
  BlockSource,
  BlockUi,
} from "../../src/block-widgets/registry";

const grammar = createBasaltGrammar();

interface Parsed {
  readonly state: EditorState;
  readonly tree: Tree;
}

function parse(text: string): Parsed {
  const state = EditorState.create({
    doc: text,
    extensions: [markdown({ base: markdownLanguage, extensions: grammar })],
  });
  const tree = ensureSyntaxTree(state, text.length, 5000) ?? syntaxTree(state);
  return { state, tree };
}

/** Callout marker + optional fold + title, on the projected first line. */
function calloutHeader(firstLine: string): {
  canonical: string;
  title: string;
} | null {
  // The shared regex includes the container marker; this line is projected
  // (marker already removed), so restore the one marker it expects.
  const match = CALLOUT_RE.exec(`> ${firstLine}`);
  if (!match) return null;
  const rawType = match[1];
  return {
    canonical: CALLOUT_ALIASES[rawType.toLowerCase()] ?? "note",
    title: match[3] ?? rawType,
  };
}

/**
 * Strip ONE container level's markers, using the tree's `QuoteMark` ranges.
 * Returns the projected text and the absolute document offset each projected
 * line starts at. A line without a marker is a lazy continuation and keeps
 * its full text.
 */
function projectLevel(
  parsed: Parsed,
  node: SyntaxNode,
): { text: string; lineStarts: number[] } {
  const doc = parsed.state.doc;
  const marks: { from: number; to: number }[] = [];
  parsed.tree.iterate({
    from: node.from,
    to: node.to,
    enter(ref) {
      if (ref.name === "QuoteMark") {
        marks.push({ from: ref.from, to: ref.to });
      }
    },
  });

  const firstLine = doc.lineAt(node.from).number;
  const lastLine = doc.lineAt(node.to).number;

  // Typed fences (`Mermaid`, `DqlQuery`, …) are parsed as opaque blocks: the
  // custom fence parser consumes their continuation lines, so the tree has no
  // QuoteMark token inside them. Derive this level's literal prefix from the
  // first marked line and fall back to it for those opaque lines. The parser
  // still decides every line where it emitted a marker.
  const headerLine = doc.line(firstLine);
  const headerMarker = marks.find(
    (candidate) =>
      candidate.from >= headerLine.from && candidate.from <= headerLine.to,
  );
  let literalPrefix = "";
  if (headerMarker) {
    let end = headerMarker.to;
    if (doc.sliceString(end, end + 1) === " ") end += 1;
    literalPrefix = doc.sliceString(headerLine.from, end);
  }

  const lines: string[] = [];
  const lineStarts: number[] = [];
  for (let number = firstLine; number <= lastLine; number += 1) {
    const line = doc.line(number);
    const marker = marks.find(
      (candidate) =>
        candidate.from >= line.from && candidate.from <= line.to,
    );
    let start = line.from;
    if (marker) {
      start = marker.to;
      if (doc.sliceString(start, start + 1) === " ") start += 1;
    } else if (literalPrefix && line.text.startsWith(literalPrefix)) {
      start = line.from + literalPrefix.length;
    } else if (literalPrefix && line.text === literalPrefix.trimEnd()) {
      start = line.to;
    }
    lineStarts.push(start);
    lines.push(doc.sliceString(start, line.to));
  }
  return { text: lines.join("\n"), lineStarts };
}

/** Fenced body between the first and last newline. */
function fenceBody(raw: string): string {
  const first = raw.indexOf("\n");
  const last = raw.lastIndexOf("\n");
  if (first < 0 || last <= first) return "";
  return raw.slice(first + 1, last);
}

/** A leaf renderer's fake UI: no CM view, no edits, no lifecycle. */
function fakeUi(): BlockUi<void> {
  return {
    signal: new AbortController().signal,
    state: { status: "ready", value: undefined },
    host: {},
    lineAt: (pos) => ({ from: pos, to: pos, number: 1, text: "" }),
    edit: () => false,
    reveal: () => {},
    measure: () => {},
    onDispose: () => {},
  };
}

function sourceFor(raw: string, info: string): BlockSource {
  return {
    text: raw,
    content: raw,
    prefix: "",
    body: fenceBody(raw),
    info,
    from: 0,
    to: raw.length,
    mode: "live",
    raw: false,
    revealed: false,
    write: (content) => content,
  };
}

const NOOP_CALLBACKS: TableRenderCallbacks = {
  commitCell: () => {},
  commitAndAppendRow: () => {},
  focusCell: () => {},
  onAddColumn: () => {},
  onAddRow: () => {},
};

function renderTable(
  raw: string,
  host: InlineRenderHost | undefined,
): HTMLElement | null {
  const parsed = parseMarkdownTable(raw);
  if (parsed.headers.length === 0) return null;
  const wrapper = document.createElement("div");
  const table = buildTableElement(
    {
      raw,
      headers: parsed.headers,
      body: parsed.body,
      alignments: parsed.alignments,
      isLive: false,
      from: 0,
      to: raw.length,
    },
    host,
    undefined,
    wrapper,
    NOOP_CALLBACKS,
  );
  const card = document.createElement("div");
  card.className = "table-wrapper";
  card.appendChild(table);
  return card;
}

function renderMath(latex: string): HTMLElement {
  const el = document.createElement("div");
  el.className = "math math-block";
  void renderMathHtml(latex, true).then((html) => {
    el.innerHTML = html;
  });
  return el;
}

function renderMermaid(raw: string): HTMLElement {
  const mounted = mermaidBlockSpec.mount(
    sourceFor(raw, "mermaid"),
    fakeUi(),
  );
  const wrapper = document.createElement("div");
  wrapper.className = "callout-mermaid";
  wrapper.appendChild(mounted.el);
  return wrapper;
}

/** Render one block node from an already-projected text + tree. */
function renderBlock(
  parsed: Parsed,
  text: string,
  node: SyntaxNode,
  host: InlineRenderHost | undefined,
  allowChip: boolean,
): Node | null {
  const slice = text.slice(node.from, node.to);
  switch (node.name) {
    case "Paragraph": {
      const p = document.createElement("p");
      p.appendChild(renderInlineText(slice, { host }));
      return p;
    }
    case "Table":
      return renderTable(slice, host);
    case "Blockquote": {
      const projected = projectLevel(parsed, node);
      const header = calloutHeader(projected.text.split("\n")[0] ?? "");
      if (header) {
        return renderCalloutCard(projected.text, node, host, allowChip);
      }
      const quote = document.createElement("blockquote");
      quote.appendChild(renderBody(projected.text, host, allowChip));
      return quote;
    }
    case "BulletList":
    case "OrderedList": {
      const list = document.createElement(
        node.name === "BulletList" ? "ul" : "ol",
      );
      for (let child = node.firstChild; child; child = child.nextSibling) {
        if (child.name !== "ListItem") continue;
        const item = document.createElement("li");
        for (
          let inner = child.firstChild;
          inner;
          inner = inner.nextSibling
        ) {
          if (inner.name === "ListMark") continue;
          const rendered = renderBlock(parsed, text, inner, host, allowChip);
          if (rendered) item.appendChild(rendered);
        }
        list.appendChild(item);
      }
      return list;
    }
    case "FencedCode":
    case "DqlQuery":
    case "TasksQuery": {
      const pre = document.createElement("pre");
      const code = document.createElement("code");
      const info = /^```+\s*([^\s`]*)/.exec(slice)?.[1]?.toLowerCase() ?? "";
      if (info) code.className = `language-${info}`;
      code.textContent = fenceBody(slice);
      pre.appendChild(code);
      return pre;
    }
    case "Mermaid":
      return renderMermaid(slice);
    case "BlockMath": {
      const latex = slice
        .replace(/^\$\$\s*/, "")
        .replace(/\s*\$\$$/, "")
        .trim();
      return renderMath(latex);
    }
    case "HTMLBlock": {
      const el = document.createElement("div");
      el.className = "callout-html";
      el.innerHTML = sanitizeHtml(slice);
      return el;
    }
    case "ATXHeading1":
    case "ATXHeading2":
    case "ATXHeading3":
    case "ATXHeading4":
    case "ATXHeading5":
    case "ATXHeading6": {
      const level = Number(node.name.slice(-1));
      const heading = document.createElement(`h${level}`);
      heading.appendChild(renderInlineText(slice, { host }));
      return heading;
    }
    case "HorizontalRule":
      return document.createElement("hr");
    default:
      return null;
  }
}

/** Render a projected body (top-level children of its parsed tree). */
function renderBody(
  text: string,
  host: InlineRenderHost | undefined,
  allowChip: boolean,
): DocumentFragment {
  const parsed = parse(text);
  const fragment = document.createDocumentFragment();
  for (
    let child = parsed.tree.topNode.firstChild;
    child;
    child = child.nextSibling
  ) {
    const rendered = renderBlock(parsed, text, child, host, allowChip);
    if (rendered) fragment.appendChild(rendered);
  }
  return fragment;
}

function renderCalloutCard(
  projected: string,
  node: SyntaxNode,
  host: InlineRenderHost | undefined,
  allowChip: boolean,
): HTMLElement {
  const lines = projected.split("\n");
  const header = calloutHeader(lines[0] ?? "");
  const card = document.createElement("div");
  card.className = `cm-callout-container cm-callout-${header?.canonical ?? "note"}`;
  card.dataset.calloutFrom = String(node.from);
  card.dataset.calloutTo = String(node.to);

  if (allowChip) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "cm-callout-chip";
    chip.textContent = "</>";
    card.appendChild(chip);
  }

  const title = document.createElement("div");
  title.className = "callout-title";
  title.textContent = header?.title ?? "";
  card.appendChild(title);

  const body = document.createElement("div");
  body.className = "callout-content markdown-rendered";
  body.appendChild(renderBody(lines.slice(1).join("\n"), host, false));
  card.appendChild(body);
  return card;
}

export interface SpikeCallout {
  readonly el: HTMLElement | null;
  /** Absolute range the chip must reveal as raw source. */
  readonly range: { from: number; to: number } | null;
  readonly node: SyntaxNode;
}

/**
 * Render the first callout (Blockquote whose projected header is a callout)
 * that intersects `from`..`to`. One card element, nested content inside it.
 */
export function renderCalloutAt(
  state: EditorState,
  from: number,
  to: number,
  host?: InlineRenderHost,
): SpikeCallout | null {
  const tree = ensureSyntaxTree(state, state.doc.length, 5000) ?? syntaxTree(state);
  let found: SyntaxNode | null = null;
  tree.iterate({
    from,
    to,
    enter(ref) {
      if (found) return false;
      if (ref.name !== "Blockquote") return;
      const node = ref.node;
      const projected = projectLevel({ state, tree }, node);
      if (calloutHeader(projected.text.split("\n")[0] ?? "")) {
        found = node;
        return false;
      }
    },
  });
  const node = found as SyntaxNode | null;
  if (!node) return null;
  const projected = projectLevel({ state, tree }, node);
  return {
    el: renderCalloutCard(projected.text, node, host, true),
    range: { from: node.from, to: node.to },
    node,
  };
}
