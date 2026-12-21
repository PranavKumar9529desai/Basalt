/**
 * Part B — table-cell embeds render real media (ADR-084).
 *
 * The table block widget (`block-widgets/table-widget.ts`) replaces a markdown
 * table with rich <table> HTML. A `![[target]]` cell without an alias renders
 * an <img>/<video>/<audio> element when `resolveAsset` resolves the target to a
 * media file; everything else stays a clickable `.cm-table-link` carrying
 * `data-name` (consumed by the reading-mode click handler).
 *
 * Note on aliases: `![[x|y]]` is not testable at the widget level — `|` is a
 * pipe-table column separator even inside `[[…]]`, so the naive cell split
 * never hands the widget a complete wikilink. (Real embed READMEs rely on the
 * non-table embed paths for aliases.)
 */
import { existsSync, readFileSync } from "node:fs";
import path, { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { defineBlockWidget } from "../../src/block-widgets/registry";
import { tableBlockSpec } from "../../src/block-widgets/table-widget";
import {
  editSessionField,
  setEditSession,
} from "../../src/preview/edit-session";
import { buildPreviewState } from "../../src/preview/collector";
import { blockHostFacet } from "../../src/block-widgets/registry";
import { testMarkdownFixture } from "../_helpers/test-fixture";

/** The slice of `BlockWidget` a decoration exposes to a test. */
interface PreviewWidget {
  descriptor?: { specId?: string };
  toDOM?: (view?: EditorView) => HTMLElement;
}

/** Grab the first TableBlockWidget instance's rendered DOM, or null. */
function tableWidgetHtml(
  state: EditorState,
  hasFocus = false,
): HTMLElement | null {
  const preview = buildPreviewState(state, hasFocus);
  let found: HTMLElement | null = null;
  preview.decorations.between(0, state.doc.length, (_from, _to, deco) => {
    const widget = (
      deco as {
        widget?: {
          toDOM?: (view?: EditorView) => HTMLElement;
          descriptor?: { specId?: string };
        };
      }
    ).widget;
    if (widget?.toDOM && widget.descriptor?.specId === "table-block") {
      const mockView = new EditorView({ state });
      found = widget.toDOM(mockView);
    }
  });
  return found;
}

const RESOLVABLE = new Set(["photo.png", "narration.mp3", "clip.mp4"]);

const mediaResolve = blockHostFacet.of({
  resolveAsset: (target: string) =>
    RESOLVABLE.has(target) ? `asset:///vault/${target}` : null,
});

function tableFixture(doc: string, selection?: number): EditorState {
  return testMarkdownFixture(doc, {
    renderMode: "reading",
    extensions: [defineBlockWidget(tableBlockSpec), mediaResolve],
    selection,
  }).state;
}

function liveTableFixture(doc: string, selection?: number): EditorState {
  return testMarkdownFixture(doc, {
    renderMode: "live",
    extensions: [defineBlockWidget(tableBlockSpec), mediaResolve],
    selection,
  }).state;
}

describe("table block widget embeds (ADR-084 part B)", () => {
  it("renders a real <img> for a resolvable ![[…png]] cell", () => {
    const html = tableWidgetHtml(
      tableFixture("| Asset |\n|---|\n| ![[photo.png]] |"),
    );
    expect(html).not.toBeNull();
    const img = html!.querySelector("img.cm-table-media")!;
    expect(img).not.toBeNull();
    expect(img.getAttribute("src")).toBe("asset:///vault/photo.png");
    expect(img.getAttribute("data-name")).toBe("photo.png");
  });

  it("renders a real <img> with width/height attributes for dimensioned cell ![[photo.png|200x150]]", () => {
    const html = tableWidgetHtml(
      tableFixture("| Asset |\n|---|\n| ![[photo.png|200x150]] |"),
    );
    expect(html).not.toBeNull();
    const img = html!.querySelector("img.cm-table-media")!;
    expect(img).not.toBeNull();
    expect(img.getAttribute("src")).toBe("asset:///vault/photo.png");
    expect(img.getAttribute("width")).toBe("200");
    expect(img.getAttribute("height")).toBe("150");
  });

  it("handles escaped pipes and wikilink pipes without corrupting table columns", () => {
    const html = tableWidgetHtml(
      tableFixture(
        "| Asset | Description |\n|---|---|\n| ![[photo.png|300]] | Escaped \\| pipe in cell |",
      ),
    );
    expect(html).not.toBeNull();
    const rows = html!.querySelectorAll("tbody tr");
    expect(rows).toHaveLength(1);
    const cells = rows[0].querySelectorAll("td");
    expect(cells).toHaveLength(2);
    expect(cells[0].querySelector("img.cm-table-media")).not.toBeNull();
    expect(cells[1].textContent).toContain("Escaped | pipe in cell");
  });

  it("renders audio and video controls for their kinds", () => {
    const html = tableWidgetHtml(
      tableFixture(
        "| Audio | Video |\n|---|---|\n| ![[narration.mp3]] | ![[clip.mp4]] |",
      ),
    );
    const audio = html!.querySelector("audio.cm-table-media")!;
    const video = html!.querySelector("video.cm-table-media")!;
    expect(audio).not.toBeNull();
    expect(audio.getAttribute("controls")).not.toBeNull();
    expect(video).not.toBeNull();
    expect(video.getAttribute("controls")).not.toBeNull();
  });

  it("keeps non-media and unresolvable embeds as links, never a broken <img>", () => {
    const html = tableWidgetHtml(
      tableFixture(
        "| Note | Text | Missing |\n|---|---|---|\n| ![[notes/other]] | ![[readme.txt]] | ![[ghost.png]] |",
      ),
    );
    const links = html!.querySelectorAll(".cm-table-link");
    expect(html!.querySelector("img.cm-table-media")).toBeNull();
    expect(links).toHaveLength(3);
    expect(links[0].textContent).toBe("notes/other");
    expect(links[0].getAttribute("data-name")).toBe("notes/other");
    // .txt → resolve null → link, not a broken media tag.
    expect(links[1].getAttribute("data-name")).toBe("readme.txt");
    // Unresolvable media target → link (no broken <img> for ghost.png).
    expect(links[2].getAttribute("data-name")).toBe("ghost.png");
  });

  it("carries data-name on plain wikilinks for the reading click handler", () => {
    const html = tableWidgetHtml(tableFixture("| Note |\n|---|\n| [[Rust]] |"));
    const link = html!.querySelector(".cm-table-link")!;
    expect(link).not.toBeNull();
    expect(link.getAttribute("data-name")).toBe("Rust");
    expect(html!.querySelector("img, video, audio")).toBeNull();
  });

  it("keeps the rich table rendered inside the caret with interactive controls (live preview)", () => {
    const doc = "| Asset |\n|---|\n| ![[photo.png]] |\n\nplain";
    const liveHtml = tableWidgetHtml(liveTableFixture(doc, 6)); // caret inside table
    expect(liveHtml).not.toBeNull();
    // Live preview includes code toggle button and add col/row buttons
    expect(liveHtml!.querySelector(".cm-table-btn-code")).not.toBeNull();
    expect(liveHtml!.querySelector(".cm-table-add-col-btn")).not.toBeNull();
    expect(liveHtml!.querySelector(".cm-table-add-row-btn")).not.toBeNull();
    // Cells in live preview have contenteditable enabled
    const th = liveHtml!.querySelector("th")!;
    expect(th.getAttribute("contenteditable")).toBe("plaintext-only");
  });

  it("renders clean read-only table without edit chrome in reading mode", () => {
    const doc = "| Asset |\n|---|\n| ![[photo.png]] |";
    const readingHtml = tableWidgetHtml(tableFixture(doc));
    expect(readingHtml).not.toBeNull();
    expect(readingHtml!.querySelector(".cm-table-btn-code")).toBeNull();
    expect(readingHtml!.querySelector(".cm-table-add-col-btn")).toBeNull();
    expect(readingHtml!.querySelector(".cm-table-add-row-btn")).toBeNull();
    const th = readingHtml!.querySelector("th")!;
    expect(th.getAttribute("contenteditable")).toBeNull();
  });

  it("collapses to raw source when setEditSession is dispatched, and restores when cursor moves outside", () => {
    const doc = "| Asset |\n|---|\n| ![[photo.png]] |\n\nplain";
    let state = liveTableFixture(doc, 6);
    expect(tableWidgetHtml(state)).not.toBeNull();

    // Toggle raw mode for table spanning [0, 27]
    state = state.update({
      effects: setEditSession.of({ from: 0, to: 27, kind: "table" }),
    }).state;
    // Raw override is focus-gated: a blurred pane keeps the rendered table.
    expect(tableWidgetHtml(state)).not.toBeNull();
    expect(tableWidgetHtml(state, true)).toBeNull();

    // Move selection outside the table
    const outside = doc.indexOf("plain");
    state = state.update({
      selection: { anchor: outside },
    }).state;
    expect(tableWidgetHtml(state, true)).not.toBeNull();
  });

  it("puts the add-column and add-row strips on the table edges, not on ghost cells", () => {
    const doc = "| Product | Price |\n|---|---|\n| Laptop | $1000 |";
    const liveHtml = tableWidgetHtml(liveTableFixture(doc, 0));
    expect(liveHtml).not.toBeNull();

    // Obsidian model: the grid holds only real cells — no ghost column or row
    // is injected, so hovering never resizes the table.
    expect(liveHtml!.querySelector(".cm-table-ghost-col-th")).toBeNull();
    expect(liveHtml!.querySelector(".cm-table-ghost-col-td")).toBeNull();
    expect(liveHtml!.querySelector(".cm-table-ghost-row")).toBeNull();
    expect(liveHtml!.querySelectorAll("th").length).toBe(2);
    expect(liveHtml!.querySelectorAll("tr").length).toBe(2);

    const container = liveHtml!.querySelector(".cm-table-container")!;
    const addColBtn = container.querySelector(".cm-table-add-col-btn")!;
    const addRowBtn = container.querySelector(".cm-table-add-row-btn")!;

    // Both strips are direct children of the container, which is the table's
    // own box — that is what pins `left: 100%` / `top: 100%` to the edge.
    expect(addColBtn.parentElement).toBe(container);
    expect(addRowBtn.parentElement).toBe(container);
    expect(addColBtn.getAttribute("aria-label")).toBe(
      "Add column to the right",
    );
    expect(addRowBtn.getAttribute("aria-label")).toBe("Add row below");
    // Tooltip text rides the shared `data-tooltip` chip convention.
    expect((addColBtn as HTMLElement).dataset.tooltip).toBe(
      "Add column to the right",
    );
    expect((addRowBtn as HTMLElement).dataset.tooltip).toBe("Add row below");
    // The tooltip reveal is gated on the "+" icon, so the icon must be a real
    // element inside the strip — not a bare svg child of the full-height button.
    expect(addColBtn.querySelector(".cm-table-add-icon svg")).not.toBeNull();
    expect(addRowBtn.querySelector(".cm-table-add-icon svg")).not.toBeNull();
  });

  it("adds a row or a column when its edge strip is pressed", () => {
    const doc = "| A | B |\n|---|---|\n| 1 | 2 |";
    const fixture = testMarkdownFixture(doc, {
      renderMode: "live",
      extensions: [defineBlockWidget(tableBlockSpec), mediaResolve],
    });
    const view = new EditorView({ state: fixture.state });
    const preview = buildPreviewState(fixture.state, false);
    let widgetObj: { toDOM: (view?: EditorView) => HTMLElement } | null = null;
    preview.decorations.between(
      0,
      fixture.state.doc.length,
      (_from, _to, deco) => {
        const w = (deco as { widget?: unknown }).widget as {
          descriptor?: { specId?: string };
          toDOM?: (view?: EditorView) => HTMLElement;
        };
        if (w?.toDOM && w.descriptor?.specId === "table-block") {
          widgetObj = w as { toDOM: (view?: EditorView) => HTMLElement };
        }
      },
    );
    expect(widgetObj).not.toBeNull();

    const press = (selector: string) => {
      const dom = widgetObj!.toDOM(view);
      const strip = dom.querySelector(selector)!;
      strip.dispatchEvent(
        new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
      );
    };

    press(".cm-table-add-col-btn");
    expect(view.state.doc.toString().split("\n")[2]).toBe("| 1 | 2 |  |");
    view.destroy();
  });

  it("anchors code button inside .cm-table-container and dispatches raw mode on click", () => {
    const doc = "| Product | Price |\n|---|---|\n| Laptop | $1000 |";
    const fixture = testMarkdownFixture(doc, {
      renderMode: "live",
      extensions: [defineBlockWidget(tableBlockSpec), mediaResolve],
    });
    const view = new EditorView({ state: fixture.state });
    const preview = buildPreviewState(fixture.state, false);
    let widgetObj: PreviewWidget | null = null;
    preview.decorations.between(
      0,
      fixture.state.doc.length,
      (_from, _to, deco) => {
        if (typeof deco !== "object" || deco === null || !("widget" in deco)) {
          return;
        }
        const widget = deco.widget;
        if (typeof widget !== "object" || widget === null) return;
        // The decoration seam erases `WidgetType`; this is the boundary
        // where the concrete shape is known again.
        const candidate = widget as PreviewWidget;
        if (candidate.descriptor?.specId === "table-block") {
          widgetObj = candidate;
        }
      },
    );
    expect(widgetObj).not.toBeNull();
    const dom = widgetObj!.toDOM!(view);

    const container = dom.querySelector(".cm-table-container")!;
    const codeBtn = container.querySelector(".cm-code-btn-toggle")!;
    expect(codeBtn).not.toBeNull();
    expect(codeBtn.parentElement).toBe(container);

    // Clicking code toggle dispatches setEditSession
    codeBtn.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
    );
    const rawRange = view.state.field(editSessionField, false);
    expect(rawRange).not.toBeNull();
    expect(rawRange!.from).toBe(0);
    expect(rawRange!.to).toBe(doc.length);
    view.destroy();
  });

  it("commits a cell edit when the table is followed by a TBLFM line", () => {
    // The commit rewrites one line past the block span; the kernel must allow
    // that bounded lookahead or the document silently stays unchanged.
    const doc =
      "| A | B |\n|---|---|\n| 1 | 2 |\n<!-- TBLFM: $2=$1*2 -->";
    const fixture = testMarkdownFixture(doc, {
      renderMode: "live",
      extensions: [defineBlockWidget(tableBlockSpec), mediaResolve],
      selection: doc.length,
    });
    const view = new EditorView({ state: fixture.state });
    try {
      const preview = buildPreviewState(fixture.state, false);
      let dom: HTMLElement | null = null;
      preview.decorations.between(0, fixture.state.doc.length, (_from, _to, deco) => {
        if (typeof deco !== "object" || deco === null || !("widget" in deco)) {
          return;
        }
        const widget = deco.widget;
        if (typeof widget !== "object" || widget === null) return;
        if (!("toDOM" in widget) || typeof widget.toDOM !== "function") return;
        dom = widget.toDOM(view);
      });
      expect(dom).not.toBeNull();

      const cell = dom!.querySelector<HTMLElement>("tbody td")!;
      expect(cell.dataset.raw).toBe("1");
      cell.textContent = "5";
      cell.dispatchEvent(new Event("blur"));

      const text = view.state.doc.toString();
      expect(text).toContain("| 5 | 10 |");
      expect(text).toContain("<!-- TBLFM: $2=$1*2 -->");
    } finally {
      view.destroy();
    }
  });
});

/**
 * The table theme owns chrome only. Cell grid, header weight, zebra rows and
 * cell inline styling come from the shared prose recipe, so a Markdown table
 * and a raw-HTML table cannot drift apart (spec #430).
 */
const CONTENT_PROPERTIES = new Set([
  "padding",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "border",
  "border-top",
  "border-right",
  "border-bottom",
  "border-left",
  "border-color",
  "border-style",
  "border-width",
  "border-collapse",
  "font-weight",
  "font-family",
  "font-size",
  "font-variant-numeric",
  "color",
  "background",
  "background-color",
  "min-width",
  "max-width",
  "width",
  "white-space",
  "overflow-wrap",
  "word-break",
  "vertical-align",
  "text-align",
]);

const CELL_ELEMENTS = new Set(["th", "td", "table", "tr"]);

function subjectElement(selector: string): string | null {
  const last = selector.split(/[\s>+~]+/).filter(Boolean).pop() ?? "";
  const match = /^([a-z][a-z0-9]*)/i.exec(last);
  return match ? match[1].toLowerCase() : null;
}

interface ThemeRule {
  selector: string;
  properties: string[];
}

function styleRules(): ThemeRule[] {
  const found: ThemeRule[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList | undefined;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    for (const rule of Array.from(rules ?? [])) {
      const styleRule = rule as CSSStyleRule;
      const selector = styleRule.selectorText;
      if (!selector || !styleRule.style) continue;
      found.push({ selector, properties: Array.from(styleRule.style) });
    }
  }
  return found;
}

/** Rules that style a table cell, header or the table box itself. */
function tableContentRules(): ThemeRule[] {
  return styleRules().filter(
    (rule) =>
      rule.selector.includes(".cm-table-block") &&
      !rule.selector.includes(":focus") &&
      rule.selector
        .split(",")
        .map((group) => subjectElement(group.trim()))
        .some((element) => element !== null && CELL_ELEMENTS.has(element)),
  );
}

function proseRecipe(): string {
  const repoRoot = [process.cwd(), resolve(process.cwd(), "..")].find((dir) =>
    existsSync(resolve(dir, "packages/ui/src/styles/editor.css")),
  );
  if (!repoRoot) {
    throw new Error("cannot locate packages/ui/src/styles/editor.css");
  }
  const css = readFileSync(
    path.resolve(repoRoot, "packages/ui/src/styles/editor.css"),
    "utf8",
  );
  const start = css.indexOf("/* ==== prose-scope:start ==== */");
  const end = css.indexOf("/* ==== prose-scope:end ==== */");
  return css.slice(start, end);
}

describe("table theme chrome-only", () => {
  it("declares no cell, header, zebra or inline-content styling", () => {
    // Mounting a table widget publishes TABLE_BLOCK_THEME into the document.
    tableWidgetHtml(liveTableFixture("| a | b |\n| --- | --- |\n| 1 | 2 |"));
    const offenders = tableContentRules().flatMap((rule) =>
      rule.properties
        .filter((property) => CONTENT_PROPERTIES.has(property))
        .map((property) => `${rule.selector} { ${property} }`),
    );
    expect(offenders).toEqual([]);
  });

  it("keeps the interactive chrome: scroll box, add strips, copy control", () => {
    const state = liveTableFixture("| a | b |\n| --- | --- |\n| 1 | 2 |");
    const frame = tableWidgetHtml(state);
    expect(frame).not.toBeNull();
    expect(frame!.classList.contains("cm-block-frame")).toBe(true);
    expect(
      frame!.firstElementChild?.classList.contains("cm-table-block"),
    ).toBe(true);
    expect(frame!.querySelector(".cm-table-btn-code")).not.toBeNull();
    const selectors = styleRules()
      .map((rule) => rule.selector)
      .join(" ");
    expect(selectors).toContain(".cm-table-btn-code");
    expect(selectors).toContain(".cm-table-interactive");
  });

  it("publishes the canonical grid in the prose recipe", () => {
    const prose = proseRecipe();
    for (const selector of [
      ":where(.sat-prose) :where(table)",
      ":where(.sat-prose) :where(th)",
      ":where(.sat-prose) :where(td)",
    ]) {
      expect(prose).toContain(selector);
    }
    expect(prose).toContain("font-variant-numeric: tabular-nums");
    expect(prose).toContain("min-width: 6ch");
    expect(prose).toContain(":where(tr:nth-child(even))");
  });
});
