/**
 * Find & replace integration (Phase 3 Tier-1 feature). The engine is
 * `@codemirror/search`; the panel UI is ours (`basalt-find`). These tests pin
 * user-visible behaviour: open find-only, count + navigation, replace row
 * opt-in, read-only find, and no dependence on CM's stock `.cm-search` DOM.
 */
import { afterEach, describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { closeSearchPanel } from "@codemirror/search";
import { undo } from "@codemirror/commands";
import { createEditorExtensions } from "../../src/editor";
import { openFind } from "../../src/search/find-commands";

function buildView(doc: string, readOnly = false): { view: EditorView } {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const extensions = createEditorExtensions({});
  const view = new EditorView({
    state: EditorState.create({
      doc,
      extensions: readOnly
        ? [...extensions, EditorState.readOnly.of(true), EditorView.editable.of(false)]
        : extensions,
    }),
    parent,
  });
  views.push(view);
  return { view };
}

const views: EditorView[] = [];

function panel(view: EditorView): HTMLElement {
  const el = view.dom.querySelector<HTMLElement>(".basalt-find");
  if (!el) throw new Error("find panel not rendered");
  return el;
}

function searchInput(view: EditorView): HTMLInputElement {
  const el = panel(view).querySelector<HTMLInputElement>(".basalt-find-input[main-field]");
  if (!el) throw new Error("search input missing");
  return el;
}

function replaceInput(view: EditorView): HTMLInputElement {
  const el = panel(view).querySelector<HTMLInputElement>(".basalt-find-input[name='replace']");
  if (!el) throw new Error("replace input missing");
  return el;
}

function counterText(view: EditorView): string {
  return panel(view).querySelector(".basalt-find-counter")?.textContent ?? "";
}

function type(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.innerHTML = "";
});

describe("find panel", () => {
  it("opens find-only with a live match counter", async () => {
    const { view } = buildView("alpha beta alpha");
    expect(view.dom.querySelector(".basalt-find")).toBeNull();

    openFind(view);

    expect(panel(view)).toBeTruthy();
    expect(view.dom.querySelector(".cm-search")).toBeNull();

    type(searchInput(view), "alpha");
    await Promise.resolve();
    expect(counterText(view)).toBe("1 / 2");
    expect(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to)).toBe(
      "alpha",
    );

    // The replace row is opt-in — collapsed it takes no space.
    const replaceRow = panel(view).querySelector<HTMLElement>(".basalt-find-replace");
    expect(replaceRow?.hidden).toBe(true);
  });

  it("navigates matches and wraps, keeping the counter in sync", async () => {
    const { view } = buildView("alpha beta alpha");
    openFind(view);
    type(searchInput(view), "alpha");
    await Promise.resolve();

    const first = view.state.selection.main.from;
    panel(view).querySelector<HTMLButtonElement>("[aria-label='Next match']")?.click();
    expect(view.state.selection.main.from).toBeGreaterThan(first);
    expect(counterText(view)).toBe("2 / 2");

    panel(view).querySelector<HTMLButtonElement>("[aria-label='Next match']")?.click();
    expect(view.state.selection.main.from).toBe(first);
    expect(counterText(view)).toBe("1 / 2");
  });

  it("reveals the replace row on Cmd+H and replaces the current match", async () => {
    const { view } = buildView("alpha beta alpha");
    openFind(view, "replace");

    expect(panel(view).querySelector(".basalt-find-replace")).not.toBeNull();
    expect(document.activeElement).toBe(replaceInput(view));

    type(searchInput(view), "alpha");
    await Promise.resolve();
    type(replaceInput(view), "omega");
    panel(view).querySelector<HTMLButtonElement>("[aria-label='Replace current match']")?.click();

    expect(view.state.doc.toString()).toBe("omega beta alpha");
  });

  it("replaces all matches in one undoable step", () => {
    const { view } = buildView("alpha beta alpha\nfrontmatter alpha");
    openFind(view, "replace");

    type(searchInput(view), "alpha");
    type(replaceInput(view), "omega");
    panel(view).querySelector<HTMLButtonElement>("[aria-label='Replace all matches']")?.click();

    expect(view.state.doc.toString()).toBe("omega beta omega\nfrontmatter omega");

    undo(view);
    expect(view.state.doc.toString()).toBe("alpha beta alpha\nfrontmatter alpha");
  });

  it("keeps replace focus when Cmd+H is pressed on an already-open panel", async () => {
    const { view } = buildView("alpha beta alpha");
    openFind(view, "find");
    type(searchInput(view), "alpha");
    await Promise.resolve();

    openFind(view, "replace");

    const replace = panel(view).querySelector<HTMLElement>(".basalt-find-replace");
    expect(replace?.hidden).toBe(false);
    expect(document.activeElement).toBe(replaceInput(view));
    expect(searchInput(view).value).toBe("alpha");
  });

  it("shows an invalid-pattern state and disables navigation", () => {
    const { view } = buildView("alpha");
    openFind(view);

    panel(view).querySelector<HTMLButtonElement>("[aria-label='Regular expression']")?.click();
    type(searchInput(view), "[");

    expect(counterText(view)).toBe("Invalid pattern");
    expect(panel(view).querySelector<HTMLButtonElement>("[aria-label='Next match']")?.disabled).toBe(
      true,
    );
  });

  it("shows no-results state for a query with zero matches", () => {
    const { view } = buildView("alpha");
    openFind(view);
    type(searchInput(view), "zzz");
    expect(counterText(view)).toBe("No results");
  });

  it("seeds the query from the selection and closes with Escape", () => {
    const { view } = buildView("alpha beta gamma");
    view.dispatch({ selection: { anchor: 6, head: 10 } });

    openFind(view);
    expect(searchInput(view).value).toBe("beta");

    searchInput(view).dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(view.dom.querySelector(".basalt-find")).toBeNull();
    expect(view.dom.contains(document.activeElement)).toBe(true);

    // Reopening pre-fills from the new selection, not the stale query.
    view.dispatch({ selection: { anchor: 0, head: 5 } });
    openFind(view);
    expect(searchInput(view).value).toBe("alpha");
  });

  it("labels every icon with a themed tooltip on hover", () => {
    const { view } = buildView("alpha");
    openFind(view);

    const toggle = panel(view).querySelector<HTMLButtonElement>("[aria-label='Match case']");
    expect(toggle).not.toBeNull();
    toggle?.dispatchEvent(new Event("pointerover", { bubbles: true }));

    const tooltip = document.querySelector<HTMLElement>(".basalt-find-tooltip");
    expect(tooltip?.textContent).toBe("Match case");
    expect(tooltip?.style.display).toBe("block");
    // Native title bubbles are not used.
    expect(toggle?.getAttribute("title")).toBeNull();

    toggle?.dispatchEvent(new Event("pointerout", { bubbles: true }));
    expect(tooltip?.style.display).toBe("none");
  });

  it("reading mode keeps find and omits replace", async () => {
    const { view } = buildView("# Title\ncontent content", true);
    openFind(view);

    expect(panel(view).querySelector(".basalt-find-replace")).toBeNull();
    expect(panel(view).querySelector(".basalt-find-expand")).toBeNull();

    type(searchInput(view), "content");
    await Promise.resolve();
    expect(counterText(view)).toBe("1 / 2");

    // searchKeymap lives in the shared base group, so F3 navigates in reading
    // mode too (the input group is swapped out there).
    const first = view.state.selection.main.from;
    view.contentDOM.dispatchEvent(
      new KeyboardEvent("keydown", { key: "F3", bubbles: true, cancelable: true }),
    );
    expect(view.state.selection.main.from).toBeGreaterThan(first);

    closeSearchPanel(view);
  });
});
