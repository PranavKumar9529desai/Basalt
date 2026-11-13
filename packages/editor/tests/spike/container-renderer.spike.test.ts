/**
 * SPIKE test for the single-owner container renderer.
 *
 * These assertions are the acceptance criteria for adopting the Obsidian
 * model: one card element per callout, tree-derived content offsets, nested
 * content rendered inside that element through the existing engines, and a
 * chip that carries the raw-source range. Nothing here touches the editor's
 * extension stack.
 */
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { createBasaltGrammar } from "../../src/syntax/registry";
import { setMermaidVaultTrust } from "../../src/block-widgets/mermaid-widget";
import {
  renderCalloutAt,
  type SpikeCallout,
} from "../_helpers/container-renderer.spike";

const grammar = createBasaltGrammar();

function stateFor(doc: string): EditorState {
  return EditorState.create({
    doc,
    extensions: [markdown({ base: markdownLanguage, extensions: grammar })],
  });
}

function render(doc: string): SpikeCallout {
  const result = renderCalloutAt(stateFor(doc), 0, doc.length);
  expect(result).not.toBeNull();
  return result!;
}

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, String(value)),
    removeItem: (key: string) => void store.delete(key),
    clear: () => void store.clear(),
  });
  setMermaidVaultTrust(true);
});

afterEach(() => {
  setMermaidVaultTrust(false);
  vi.unstubAllGlobals();
});

describe("container renderer spike", () => {
  it("renders a callout as one card owning header, body, and chip", () => {
    const doc = `> [!note] Math inside a callout
> Hover the equation or this text.
>
> $$x^2$$

after`;
    const { el, range, node } = render(doc);
    expect(el).not.toBeNull();
    expect(el!.classList.contains("cm-callout-container")).toBe(true);
    expect(el!.classList.contains("cm-callout-note")).toBe(true);
    expect(el!.querySelector(".callout-title")?.textContent).toBe(
      "Math inside a callout",
    );

    const chip = el!.querySelector<HTMLElement>(".cm-callout-chip");
    expect(chip).not.toBeNull();
    // The chip is the raw-toggle contract: one range, no hover geometry.
    expect(range).toEqual({ from: node.from, to: node.to });
    expect(el!.dataset.calloutFrom).toBe(String(node.from));
    expect(el!.dataset.calloutTo).toBe(String(node.to));
  });

  it("renders a table inside the card with clean cells and no editing chrome", () => {
    const doc = `> [!info] Table inside a callout
> The table currently gets an extra \`>\` column on the left.
>
> | Formula | Domain |
> | --- | --- |
> | $x^2$ | Algebra |
> | $\\int_0^1 x\\,dx$ | Calculus |

after`;
    const { el } = render(doc);
    const table = el!.querySelector(".callout-content table.cm-table-rendered");
    expect(table).not.toBeNull();

    const texts = Array.from(table!.querySelectorAll("th, td")).map((cell) =>
      (cell.textContent ?? "").trim(),
    );
    expect(texts).toContain("Formula");
    expect(texts).toContain("Domain");
    expect(texts).toContain("Algebra");
    expect(texts.some((text) => text.includes(">"))).toBe(false);
    expect(table!.querySelector("[contenteditable]")).toBeNull();
  });

  it("renders code and HTML as container content, not sibling widgets", () => {
    const doc = `> [!bug] Code and HTML
> Fenced code and HTML blocks have no source chip.
>
> \`\`\`js
> const answer = 42;
> \`\`\`
>
> <div>Raw HTML block inside a callout</div>

after`;
    const { el } = render(doc);
    const code = el!.querySelector(".callout-content pre code");
    expect(code).not.toBeNull();
    expect(code!.className).toBe("language-js");
    expect(code!.textContent).toBe("const answer = 42;");
    expect(code!.textContent).not.toContain(">");

    const html = el!.querySelector(".callout-content .callout-html div");
    expect(html?.textContent).toBe("Raw HTML block inside a callout");
    expect(el!.querySelector(".callout-html")?.textContent).not.toContain(
      "> <div>",
    );
  });

  it("renders a mermaid fence through the real widget spec inside the card", async () => {
    const doc = `> [!tip] Diagram inside a callout
>
> \`\`\`mermaid
> graph TD
>   A[Note] --> B[Callout]
> \`\`\`

after`;
    const { el } = render(doc);
    document.body.appendChild(el!);
    const wrapper = el!.querySelector(".callout-content .callout-mermaid");
    expect(wrapper).not.toBeNull();
    expect(wrapper!.querySelector(".cm-mermaid-container")).not.toBeNull();
    await vi.waitFor(() => {
      expect(wrapper!.querySelector(".cm-mermaid-svg svg")).not.toBeNull();
    });
    expect(el!.querySelector(".cm-mermaid-error")).toBeNull();
    el!.remove();
  });

  it("projects a plain blockquote and multi-line math with no markers", async () => {
    const doc = `> [!warning] Quote inside a callout
> The whole callout is one source unit.
> > A quoted line.
> >
> > $$y = mx + b$$

after`;
    const { el } = render(doc);
    const quote = el!.querySelector(".callout-content blockquote");
    expect(quote).not.toBeNull();
    expect(quote!.textContent).toContain("A quoted line.");
    expect(quote!.textContent).not.toContain("> >");

    await vi.waitFor(() => {
      expect(el!.querySelector(".callout-content .math-block .katex")).not.toBeNull();
    });
    expect(el!.textContent).not.toContain("$$y = mx + b$$");
  });

  it("renders a nested callout inside the outer card with only the outer chip", () => {
    const doc = `> [!note] Outer callout
> outer text
> > [!tip] Inner callout
> > inner text

after`;
    const { el } = render(doc);
    const inner = el!.querySelector(".callout-content .cm-callout-container");
    expect(inner).not.toBeNull();
    expect(inner!.classList.contains("cm-callout-tip")).toBe(true);
    expect(el!.querySelectorAll(".cm-callout-chip")).toHaveLength(1);
  });

  it("projects multi-line $$…$$ without continuation markers", async () => {
    const doc = `> [!note] Multi-line math
>
> $$
> \\begin{aligned}
> a &= b \\\\
> c &= d
> \\end{aligned}
> $$

after`;
    const { el } = render(doc);
    const math = el!.querySelector<HTMLElement>(
      ".callout-content .math-block",
    );
    expect(math).not.toBeNull();
    await vi.waitFor(() => {
      expect(math!.querySelector(".katex")).not.toBeNull();
    });
    expect(math!.textContent).not.toContain(">");
  });
});
