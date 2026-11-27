import { EditorView } from "@codemirror/view";
import { highlightTree } from "@lezer/highlight";
import { glyphSvg } from "@workspace/ui/components/icons";
import type { BlockSource, BlockWidgetSpec } from "./registry";
import { codeSyntaxHighlighter } from "../syntax/code-highlight-style";
import { matchCodeLanguage } from "../syntax/code-languages";

/**
 * Reading-mode code card.
 *
 * Obsidian renders a fenced block as `<pre>` in reading view and as painted
 * CodeMirror lines in live preview. The live editor keeps the line path; this
 * widget supplies the reading-mode card the line boxes cannot produce: one
 * padded box with the block radius, border, horizontal scroll and a
 * hover-revealed copy control.
 */

/** Highlight with the editor's own tag→class map, so a reading card and an
 *  editable code block resolve the same `--sat-syntax-*` theme tokens. */
async function highlight(code: string, info: string): Promise<Node[]> {
  const description = matchCodeLanguage(info);
  if (!description) return [document.createTextNode(code)];
  try {
    const support = await description.load();
    const tree = support.language.parser.parse(code);
    const nodes: Node[] = [];
    let pos = 0;
    highlightTree(tree, codeSyntaxHighlighter, (from, to, classes) => {
      if (from > pos) {
        nodes.push(document.createTextNode(code.slice(pos, from)));
      }
      const span = document.createElement("span");
      span.className = classes;
      span.textContent = code.slice(from, to);
      nodes.push(span);
      pos = to;
    });
    if (pos < code.length) {
      nodes.push(document.createTextNode(code.slice(pos)));
    }
    return nodes;
  } catch {
    return [document.createTextNode(code)];
  }
}

const CODE_BACKGROUND =
  "var(--code-background, var(--sat-editor-code-bg, var(--sat-surface-2)))";
const CODE_FOREGROUND =
  "var(--code-normal, var(--sat-editor-code-fg, var(--sat-text-primary)))";
const CODE_RADIUS =
  "var(--code-radius, var(--sat-editor-code-radius, var(--sat-radius-sm, 4px)))";
const CODE_BORDER_WIDTH =
  "var(--code-border-width, var(--sat-editor-code-border-width, 0px))";
const CODE_BORDER_COLOR =
  "var(--code-border-color, var(--sat-editor-code-border-color, transparent))";

export const CODE_CARD_THEME = EditorView.baseTheme({
  ".cm-code-card": {
    position: "relative",
    margin: "0",
    padding:
      "var(--sat-editor-code-card-padding-block, 12px) var(--sat-editor-code-card-padding-inline, 16px)",
    minHeight: "var(--sat-editor-code-card-min-height, 38px)",
    backgroundColor: CODE_BACKGROUND,
    color: CODE_FOREGROUND,
    border: `${CODE_BORDER_WIDTH} solid ${CODE_BORDER_COLOR}`,
    borderRadius: CODE_RADIUS,
    whiteSpace:
      "var(--code-white-space, var(--sat-editor-code-card-white-space, pre-wrap))",
    overflowX: "auto",
    boxSizing: "border-box",
    fontFamily:
      "var(--font-monospace, var(--sat-font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace))",
    fontSize: "var(--code-size, var(--sat-editor-code-font-size, 0.875em))",
    lineHeight: "var(--sat-editor-code-line-height, 1.5)",
    tabSize: 4,
  },
  ".cm-code-card code": {
    display: "block",
    font: "inherit",
    color: "inherit",
    backgroundColor: "transparent",
    border: "none",
    padding: "0",
    whiteSpace: "inherit",
    tabSize: "inherit",
  },
  // Obsidian's reading card reveals the copy button on hover; the button sits
  // inside the card with a 6px margin.
  ".cm-code-card-copy": {
    position: "absolute",
    top: "6px",
    right: "6px",
    display: "none",
    alignItems: "center",
    padding: "6px 8px",
    backgroundColor: "transparent",
    border: "none",
    borderRadius: CODE_RADIUS,
    color:
      "var(--text-muted, var(--sat-editor-code-muted, var(--sat-text-muted)))",
    fontFamily: "var(--font-interface, var(--sat-font-sans))",
    fontSize: "var(--font-ui-smaller, var(--sat-type-compact, 12px))",
    lineHeight: "1",
    cursor: "pointer",
  },
  ".cm-code-card:hover > .cm-code-card-copy, .cm-code-card-copy:focus-visible": {
    display: "inline-flex",
  },
  ".cm-code-card-copy:hover": {
    backgroundColor:
      "var(--background-modifier-hover, var(--sat-editor-code-hover-bg, var(--sat-surface-3)))",
  },
  ".cm-code-card-copy.is-copied": {
    color: "var(--sat-state-success)",
  },
  ".cm-code-card-copy.is-failed": {
    color: "var(--sat-state-danger)",
  },
});

export const codeCardSpec: BlockWidgetSpec<Node[]> = {
  id: "code-card",
  // Special fences (mermaid, dql, tasks, plugins) claim first; the card is the
  // fallback for every other fence.
  precedence: -100,
  claim: (probe) => probe.node === "FencedCode",
  span: (source) => ({ from: source.from, to: source.to }),
  fetch: (source) => {
    const code = source.body;
    return {
      key: `code-card:${source.info}:${code}`,
      load: () => highlight(code, source.info),
    };
  },
  height: () => 120,
  reveal: "never",
  events: "own",
  mount: (source, ui) => {
    let current: BlockSource = source;
    let lastKey = "";
    const pre = document.createElement("pre");
    pre.className = "cm-code-card";
    const code = document.createElement("code");
    if (source.info) code.className = `language-${source.info}`;
    pre.appendChild(code);

    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "cm-code-card-copy";
    copy.title = "Copy";
    copy.setAttribute("aria-label", "Copy");
    copy.innerHTML = glyphSvg("copy", 14);
    copy.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      // Obsidian's copy helper drops the newline that ends the last content
      // line; the card itself keeps the block's trailing blank line.
      const body = current.body;
      const text = body.endsWith("\n") ? body.slice(0, -1) : body;
      const restore = () => copy.classList.remove("is-copied", "is-failed");
      navigator.clipboard
        .writeText(text)
        .then(() => {
          copy.classList.add("is-copied");
          setTimeout(restore, 1500);
        })
        .catch(() => {
          copy.classList.add("is-failed");
          setTimeout(restore, 1500);
        });
    });
    pre.appendChild(copy);

    const paint = (next: BlockSource, state: typeof ui.state) => {
      const key = `${state.status}:${next.info}:${next.body}`;
      if (key === lastKey) return;
      lastKey = key;
      if (state.status === "ready") {
        code.replaceChildren(...state.value);
      } else {
        code.textContent = next.body;
      }
      ui.measure();
    };
    paint(source, ui.state);

    return {
      el: pre,
      update(next, nextUi) {
        current = next;
        if (next.info) code.className = `language-${next.info}`;
        else code.removeAttribute("class");
        paint(next, nextUi.state);
      },
    };
  },
  theme: CODE_CARD_THEME,
};
