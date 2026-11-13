/**
 * Nested-container rendering, from the `Hierarchical Source Ownership Cases`
 * demo note. A block inside a blockquote/callout receives a raw span whose
 * continuation lines still carry the container prefix; the kernel's projected
 * source (`content`/`prefix`/`write`) is what keeps that prefix out of table
 * cells, LaTeX, fence bodies, query text, and HTML — and what puts it back on
 * commit. The callout shell (not the widget root) owns the card background and
 * inset, so table chrome cannot escape the card.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorState, type EditorState as EditorStateType } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import { createEditorExtensions } from "../../src/editor";
import { buildPreviewState } from "../../src/preview/collector";
import { setMermaidVaultTrust } from "../../src/block-widgets/mermaid-widget";
import type { BlockSource } from "../../src/block-widgets/registry";
import type { QueryResult } from "../../src/block-widgets/query-types";
import type { EditorConfig } from "../../src/types";

const EMPTY_RESULT: QueryResult = { columns: [], rows: [], total: 0 };

function config(overrides: Partial<EditorConfig> = {}): EditorConfig {
  return {
    onFetchLinks: async () => [],
    onFetchTags: async () => [],
    onOpenLink: () => {},
    ...overrides,
  };
}

function anchorOf(doc: string): number {
  const after = doc.indexOf("after");
  return after >= 0 ? after : doc.length;
}

function mount(doc: string, overrides: Partial<EditorConfig> = {}) {
  const state = EditorState.create({
    doc,
    selection: { anchor: anchorOf(doc) },
    extensions: createEditorExtensions(config(overrides)),
  });
  const view = new EditorView({ state });
  document.body.appendChild(view.dom);
  return view;
}

function teardown(view: EditorView): void {
  view.destroy();
  view.dom.remove();
}

interface WidgetLike {
  descriptor?: { specId?: string; source?: BlockSource };
}

/** Sources exactly as the kernel handed them to the specs of one build. */
function projectedSources(state: EditorStateType): Map<string, BlockSource> {
  const out = new Map<string, BlockSource>();
  buildPreviewState(state, false).decorations.between(
    0,
    state.doc.length,
    (_from, _to, deco) => {
      // CM's public `DecorationSpec` omits `widget`; replace decorations do
      // carry it, and the kernel's widget is the only shape read here.
      const spec = deco.spec as { widget?: WidgetLike };
      const widget = spec.widget;
      const descriptor = widget?.descriptor;
      if (!descriptor?.specId || !descriptor.source) return;
      if (!out.has(descriptor.specId)) {
        out.set(descriptor.specId, descriptor.source);
      }
    },
  );
  return out;
}

function stateFor(doc: string, overrides: Partial<EditorConfig> = {}) {
  return EditorState.create({
    doc,
    selection: { anchor: anchorOf(doc) },
    extensions: createEditorExtensions(config(overrides)),
  });
}

/** Commit `text` into a table cell the way a user does: focus, type, blur. */
function commitTableCell(
  root: HTMLElement,
  row: number,
  col: number,
  text: string,
): void {
  const cell = root.querySelector<HTMLElement>(
    `[data-row="${row}"][data-col="${col}"]`,
  );
  expect(cell).not.toBeNull();
  cell!.dispatchEvent(new FocusEvent("focus"));
  cell!.textContent = text;
  cell!.dispatchEvent(new FocusEvent("blur"));
}

beforeEach(() => {
  // Mermaid renders a trust banner (no diagram) in an untrusted vault.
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

describe("callout + table", () => {
  const DOC = `> [!info] Table inside a callout
> The table currently gets an extra \`>\` column on the left.
>
> | Formula | Domain |
> | --- | --- |
> | $x^2$ | Algebra |
> | $\\int_0^1 x\\,dx$ | Calculus |

after`;

  it("projects the source and renders clean cells with no `>`", () => {
    const source = projectedSources(stateFor(DOC)).get("table-block");
    expect(source).toBeDefined();
    expect(source!.content.startsWith("| Formula | Domain |")).toBe(true);
    expect(
      source!.content.split("\n").every((line) => !line.startsWith("> ")),
    ).toBe(true);

    const view = mount(DOC);
    const shell = view.dom.querySelector<HTMLElement>(".cm-block-shell");
    expect(shell).not.toBeNull();
    expect(shell!.querySelector(".cm-table-block")).not.toBeNull();

    const cells = Array.from(
      view.dom.querySelectorAll<HTMLElement>(
        ".cm-table-block th, .cm-table-block td",
      ),
    );
    const texts = cells.map((cell) => (cell.textContent ?? "").trim());
    expect(texts).toContain("Formula");
    expect(texts).toContain("Domain");
    expect(texts).toContain("Algebra");
    expect(texts.some((text) => text.includes(">"))).toBe(false);

    // The shell owns the card inset; the table's negative gutter is reset so
    // the table cannot start at the callout border or escape the card.
    expect(getComputedStyle(shell!).paddingLeft).toBe("16px");
    const table = view.dom.querySelector<HTMLElement>(".cm-table-block");
    expect(getComputedStyle(table!).marginLeft).toBe("0px");
    teardown(view);
  });

  it("keeps `> ` on every table line after a cell edit and a row insert", () => {
    const view = mount(DOC);
    commitTableCell(view.dom, 1, 1, "Algebraic");

    let lines = view.state.doc.toString().split("\n");
    const edited = lines.filter((line) => line.includes("Algebraic"));
    expect(edited).toHaveLength(1);
    expect(edited[0].startsWith("> |")).toBe(true);
    expect(edited[0]).not.toMatch(/\|\s*>/);

    const addRow = view.dom.querySelector<HTMLElement>(
      ".cm-table-add-row-btn",
    );
    expect(addRow).not.toBeNull();
    addRow!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));

    lines = view.state.doc.toString().split("\n");
    const tableLines = lines.filter((line) => line.includes("|"));
    expect(tableLines.length).toBeGreaterThan(4);
    expect(tableLines.every((line) => line.startsWith("> "))).toBe(true);
    expect(view.state.doc.toString()).not.toContain("| >");
    teardown(view);
  });
});

describe("callout + mermaid", () => {
  const DOC = `> [!tip] Diagram inside a callout
> The callout chip should be the only source control.
>
> \`\`\`mermaid
> graph TD
>   A[Note] --> B[Callout]
> \`\`\`

after`;

  it("renders inside the shell with no code chrome and no `>` in the body", () => {
    const source = projectedSources(stateFor(DOC)).get("mermaid");
    expect(source).toBeDefined();
    expect(source!.body.startsWith("graph TD")).toBe(true);
    expect(
      source!.body.split("\n").every((line) => !line.startsWith("> ")),
    ).toBe(true);

    const view = mount(DOC);
    const shell = view.dom.querySelector<HTMLElement>(".cm-block-shell");
    expect(shell).not.toBeNull();
    expect(shell!.querySelector(".cm-mermaid-container")).not.toBeNull();

    // One owner: the widget claim pre-empts code line classes and the copy
    // flair, so no gray code bar sits above the diagram.
    expect(view.dom.querySelector(".cm-code-flair")).toBeNull();
    expect(view.dom.querySelectorAll(".cm-line.cm-live-code")).toHaveLength(0);
    expect(view.dom.querySelector(".cm-mermaid-error")).toBeNull();
    teardown(view);
  });

  it("keeps the shell class after the async diagram mount", async () => {
    const view = mount(DOC);
    const shell = view.dom.querySelector<HTMLElement>(".cm-block-shell");
    expect(shell).not.toBeNull();

    await vi.waitFor(() => {
      expect(shell!.querySelector(".cm-mermaid-svg svg")).not.toBeNull();
    });
    expect(view.dom.contains(shell)).toBe(true);
    expect(shell!.classList.contains("cm-block-shell")).toBe(true);
    expect(shell!.classList.contains("cm-callout-shell")).toBe(true);
    expect(shell!.classList.contains("cm-callout-tip")).toBe(true);
    expect(shell!.querySelector(".cm-mermaid-container")).not.toBeNull();
    expect(view.dom.querySelector(".cm-mermaid-error")).toBeNull();
    teardown(view);
  });
});

describe("callout + queries", () => {
  const DOC = `> [!example] Query widgets inside a callout
> Queries currently receive \`> \` in the query text.
>
> \`\`\`dql
> TABLE file.name
> LIMIT 3
> \`\`\`
>
> \`\`\`tasks
> not done
> \`\`\`

after`;

  it("passes container-free query text to both engines", async () => {
    const dql: string[] = [];
    const tasks: unknown[] = [];
    const view = mount(DOC, {
      runQuery: async (text) => {
        dql.push(text);
        return EMPTY_RESULT;
      },
      runTasksQuery: async (query) => {
        tasks.push(query);
        return EMPTY_RESULT;
      },
    });

    await vi.waitFor(() => {
      expect(dql).toHaveLength(1);
      expect(tasks).toHaveLength(1);
    });
    expect(dql[0]).toBe("TABLE file.name\nLIMIT 3");
    expect(dql[0]).not.toContain(">");
    expect(JSON.stringify(tasks[0])).not.toContain(">");
    expect(view.dom.textContent ?? "").not.toContain("Unsupported");
    teardown(view);
  });

  it("keeps the query's own chip inside a callout", async () => {
    const view = mount(DOC, {
      runQuery: async () => EMPTY_RESULT,
      runTasksQuery: async () => EMPTY_RESULT,
    });
    await vi.waitFor(() => {
      expect(view.dom.querySelector(".cm-task-result")).not.toBeNull();
    });

    // Source control follows the edit unit: the caret cannot enter this
    // widget, so its chip is the only door to the fence and must stay visible
    // inside a callout.
    const query = view.dom.querySelector<HTMLElement>(".cm-task-result")!;
    const shell = query.closest<HTMLElement>(".cm-block-shell")!;
    expect(shell.classList.contains("cm-callout-shell")).toBe(true);
    const chip = shell.querySelector<HTMLElement>(".cm-code-btn-toggle");
    expect(chip).not.toBeNull();
    expect(getComputedStyle(chip!).display).not.toBe("none");

    chip!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));

    // The chip targets the fence, not the container: the caret lands inside
    // the tasks block and the callout stays rendered.
    let fence: { from: number; to: number } | null = null;
    syntaxTree(view.state).iterate({
      enter: (node) => {
        if (node.name === "TasksQuery") fence = { from: node.from, to: node.to };
      },
    });
    expect(fence).not.toBeNull();
    const head = view.state.selection.main.head;
    expect(head).toBeGreaterThan(fence!.from);
    expect(head).toBeLessThan(fence!.to);
    expect(view.dom.querySelector(".cm-line.cm-callout-raw")).toBeNull();
    expect(view.dom.querySelector(".cm-callout-header")).not.toBeNull();
    teardown(view);
  });
});

describe("callout + display math", () => {
  it("projects multi-line $$…$$ without continuation markers", () => {
    const doc = `> [!note] Multi-line math
> Continuation lines carry \`> \` into the math source.
>
> $$
> \\begin{aligned}
> a &= b \\\\
> c &= d
> \\end{aligned}
> $$

after`;
    const source = projectedSources(stateFor(doc)).get("math-block");
    expect(source).toBeDefined();
    expect(source!.content).toBe(
      "$$\n\\begin{aligned}\na &= b \\\\\nc &= d\n\\end{aligned}\n$$",
    );
    expect(source!.content.includes(">")).toBe(false);
  });

  it("renders a plain blockquote's math inside a callout", async () => {
    const doc = `> [!warning] Quote inside a callout
> The whole callout is one source unit.
> > A quoted line.
> >
> > $$y = mx + b$$

after`;
    const view = mount(doc);
    expect(view.dom.querySelector(".cm-math-block")).not.toBeNull();
    // The container owns the inset; the quote keeps only its accent border.
    const quoteLine = view.dom.querySelector<HTMLElement>(
      ".cm-line.cm-live-blockquote",
    );
    expect(quoteLine).not.toBeNull();
    // The container owns the inset: the quote's own indent rule must not
    // target a callout line (it would add a second inset on top of 16px).
    expect(quoteLine!.matches(".cm-line.cm-live-blockquote")).toBe(true);
    expect(
      quoteLine!.matches(".cm-line.cm-live-blockquote:not(.cm-callout)"),
    ).toBe(false);
    await vi.waitFor(() => {
      expect(view.dom.querySelector(".cm-math-content .katex")).not.toBeNull();
    });
    expect(view.dom.textContent ?? "").not.toContain("$$y = mx + b$$");
    // Markers are concealed with `display: none`, so `textContent` still
    // carries them; drop the hidden spans before asserting what is on screen.
    const visible = view.dom.cloneNode(true) as HTMLElement;
    visible.querySelectorAll(".cm-live-hide").forEach((node) => node.remove());
    expect(visible.textContent ?? "").not.toContain("> >");
    teardown(view);
  });
});

describe("callout + fenced code", () => {
  it("shows the code without the container prefix and copies it clean", async () => {
    const doc = `> [!bug] The callout is the only source control
> Fenced code has no source chip.
>
> \`\`\`js
> const answer = 42;
> \`\`\`

after`;
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    const view = mount(doc);
    const codeLine = Array.from(
      view.dom.querySelectorAll<HTMLElement>(".cm-line.cm-live-code"),
    ).find((line) => line.textContent?.includes("const answer"));
    expect(codeLine).toBeDefined();

    const hidden = codeLine!.querySelector<HTMLElement>(".cm-live-hide");
    expect(hidden?.textContent).toBe("> ");
    expect(getComputedStyle(hidden!).display).toBe("none");

    const visible = codeLine!.cloneNode(true) as HTMLElement;
    visible.querySelectorAll(".cm-live-hide").forEach((node) => node.remove());
    expect(visible.textContent).toBe("const answer = 42;");

    // One painter: the callout draws the card, so the fence keeps no box of
    // its own (no background, no corners) and takes the card's right inset.
    const codeStyle = getComputedStyle(codeLine!);
    expect(codeStyle.backgroundColor).toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
    expect(codeStyle.borderTopLeftRadius).toMatch(/^0(px)?$/);

    const flair = view.dom.querySelector<HTMLElement>(".cm-code-flair");
    expect(flair).not.toBeNull();
    flair!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await vi.waitFor(() => {
      expect(writeText).toHaveBeenCalledWith("const answer = 42;");
    });
    teardown(view);
  });
});

describe("callout + HTML block", () => {
  it("renders sanitized HTML instead of the prefixed source", () => {
    const doc = `> [!bug] HTML inside a callout
> <div>Raw HTML block inside a callout</div>

after`;
    const source = projectedSources(stateFor(doc)).get("html-block");
    expect(source).toBeDefined();
    expect(source!.content).toBe(
      "<div>Raw HTML block inside a callout</div>",
    );

    const view = mount(doc);
    const block = view.dom.querySelector<HTMLElement>(".cm-live-html-block");
    expect(block).not.toBeNull();
    expect(block!.closest(".cm-block-shell.cm-callout-shell")).not.toBeNull();
    // One painter: inside the callout the HTML block keeps its text and gives
    // up its own card, so the callout edge stays continuous.
    const htmlStyle = getComputedStyle(block!);
    expect(htmlStyle.backgroundColor).toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
    expect(htmlStyle.borderTopWidth).toBe("0px");
    expect(htmlStyle.paddingLeft).toBe("0px");
    expect(block!.querySelector("div")?.textContent).toBe(
      "Raw HTML block inside a callout",
    );
    expect(block!.textContent ?? "").not.toContain("> <div>");
    teardown(view);
  });
});
