import { afterEach, describe, expect, it } from "vitest";
import {
  buildKeymapEditor as buildEditor,
  destroyKeymapEditor,
} from "../_helpers/keymap-harness";

afterEach(destroyKeymapEditor);

describe("Floating Editing Toolbar on Text Selection (T3)", () => {
  it("hides toolbar when selection is collapsed", () => {
    const { view } = buildEditor("Hello world", 0);
    const toolbar = view.dom.querySelector<HTMLElement>(".cm-floating-toolbar");

    expect(toolbar).not.toBeNull();
    expect(toolbar?.style.display).toBe("none");
  });

  it("shows toolbar when selection is non-empty", () => {
    const { view } = buildEditor("Hello world", { anchor: 0, head: 5 });
    const toolbar = view.dom.querySelector<HTMLElement>(".cm-floating-toolbar");

    expect({
      empty: view.state.selection.main.empty,
      from: view.state.selection.main.from,
      to: view.state.selection.main.to,
      display: toolbar?.style.display,
    }).toEqual({
      empty: false,
      from: 0,
      to: 5,
      display: "inline-flex",
    });
  });

  it("hides toolbar when non-empty selection collapses back to a point", () => {
    const { view } = buildEditor("Hello world", { anchor: 0, head: 5 });
    const toolbar = view.dom.querySelector<HTMLElement>(".cm-floating-toolbar");
    expect(toolbar?.style.display).toBe("inline-flex");

    view.dispatch({ selection: { anchor: 2 } });
    expect(toolbar?.style.display).toBe("none");
  });

  it("wraps selection in bold on bold button click", () => {
    const { view } = buildEditor("Hello world", { anchor: 0, head: 5 });
    const boldBtn = view.dom.querySelector<HTMLButtonElement>(
      'button[data-action="bold"]',
    );
    expect(boldBtn).not.toBeNull();

    boldBtn?.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
    );

    expect(view.state.doc.toString()).toBe("**Hello** world");
    // Selection stays on the wrapped text
    expect(view.state.selection.main.from).toBe(2);
    expect(view.state.selection.main.to).toBe(7);
  });

  it("unwraps bold formatting on bold button click when already wrapped", () => {
    const { view } = buildEditor("**Hello** world", { anchor: 0, head: 9 });
    const boldBtn = view.dom.querySelector<HTMLButtonElement>(
      'button[data-action="bold"]',
    );

    boldBtn?.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
    );

    expect(view.state.doc.toString()).toBe("Hello world");
    expect(view.state.selection.main.from).toBe(0);
    expect(view.state.selection.main.to).toBe(5);
  });

  it("wraps and unwraps italic formatting", () => {
    const { view } = buildEditor("Hello world", { anchor: 0, head: 5 });
    const italicBtn = view.dom.querySelector<HTMLButtonElement>(
      'button[data-action="italic"]',
    );

    italicBtn?.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
    );
    expect(view.state.doc.toString()).toBe("*Hello* world");

    // Click again to unwrap
    italicBtn?.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
    );
    expect(view.state.doc.toString()).toBe("Hello world");
  });

  it("wraps and unwraps strikethrough formatting", () => {
    const { view } = buildEditor("Hello world", { anchor: 6, head: 11 });
    const strikeBtn = view.dom.querySelector<HTMLButtonElement>(
      'button[data-action="strikethrough"]',
    );

    strikeBtn?.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
    );
    expect(view.state.doc.toString()).toBe("Hello ~~world~~");

    strikeBtn?.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
    );
    expect(view.state.doc.toString()).toBe("Hello world");
  });

  it("wraps and unwraps inline code formatting", () => {
    const { view } = buildEditor("const x = 1", { anchor: 6, head: 11 });
    const codeBtn = view.dom.querySelector<HTMLButtonElement>(
      'button[data-action="code"]',
    );

    codeBtn?.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
    );
    expect(view.state.doc.toString()).toBe("const `x = 1`");

    codeBtn?.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
    );
    expect(view.state.doc.toString()).toBe("const x = 1");
  });

  it("wraps with a color and stays open for the default reset", () => {
    const { view } = buildEditor("Important text", { anchor: 0, head: 9 });
    const hlBtn = view.dom.querySelector<HTMLButtonElement>(
      'button[data-action="highlight"]',
    );
    const row = (label: string) =>
      [...view.dom.querySelectorAll<HTMLElement>(
        ".cm-floating-toolbar-color-row",
      )].find((candidate) => candidate.textContent?.includes(label));
    const pick = (label: string) =>
      row(label)?.dispatchEvent(
        new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
      );

    hlBtn?.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
    );
    pick("Red");
    expect(view.state.doc.toString()).toBe("==🔴Important== text");
    // The palette stays open: trying colors is the point.
    expect(
      view.dom.querySelector(".cm-floating-toolbar-popover"),
    ).not.toBeNull();

    pick("Default");
    expect(view.state.doc.toString()).toBe("==Important== text");
  });

  it("wraps and unwraps link formatting", () => {
    const { view } = buildEditor("Basalt note", { anchor: 0, head: 6 });
    const linkBtn = view.dom.querySelector<HTMLButtonElement>(
      'button[data-action="link"]',
    );

    linkBtn?.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
    );
    expect(view.state.doc.toString()).toBe("[Basalt](url) note");

    // Select the full link and click to unwrap
    view.dispatch({ selection: { anchor: 0, head: 13 } });
    linkBtn?.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
    );
    expect(view.state.doc.toString()).toBe("Basalt note");
  });

  it("cycles heading levels on heading button click", () => {
    const { view } = buildEditor("My title", { anchor: 0, head: 8 });
    const hBtn = view.dom.querySelector<HTMLButtonElement>(
      'button[data-action="heading"]',
    );

    // Click 1: plain -> H1 (# )
    hBtn?.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
    );
    expect(view.state.doc.toString()).toBe("# My title");

    // Click 2: H1 -> H2 (## )
    hBtn?.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
    );
    expect(view.state.doc.toString()).toBe("## My title");

    // Click 3: H2 -> H3 (### )
    hBtn?.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
    );
    expect(view.state.doc.toString()).toBe("### My title");

    // Click 4: H3 -> plain text
    hBtn?.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
    );
    expect(view.state.doc.toString()).toBe("My title");
  });

  it("positions toolbar relative to coordsAtPos and flips below on top overflow", () => {
    const { view } = buildEditor("First line\nSecond line", {
      anchor: 0,
      head: 10,
    });
    const toolbar = view.dom.querySelector<HTMLElement>(".cm-floating-toolbar");

    // Case 1: coords near top of editor (e.g. top: 10) -> overflows top -> flips below selection
    view.coordsAtPos = () => ({
      top: 10,
      bottom: 28,
      left: 100,
      right: 150,
    });
    view.dispatch({ selection: { anchor: 0, head: 5 } });

    // bottom (28) - editorRect.top (0) + 8 = 36px
    expect(toolbar?.style.top).toBe("36px");

    // Case 2: coords well below top (e.g. top: 120) -> placed above selection
    view.coordsAtPos = () => ({
      top: 120,
      bottom: 138,
      left: 100,
      right: 150,
    });
    view.dispatch({ selection: { anchor: 0, head: 5 } });

    // top (120) - 36 - 8 = 76px
    expect(toolbar?.style.top).toBe("76px");
  });

  it("instantly hides toolbar when user presses a key", () => {
    const { view } = buildEditor("Hello world", { anchor: 0, head: 5 });
    const toolbar = view.dom.querySelector<HTMLElement>(".cm-floating-toolbar");
    expect(toolbar?.style.display).toBe("inline-flex");

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true }));
    expect(toolbar?.style.display).toBe("none");
  });
});
