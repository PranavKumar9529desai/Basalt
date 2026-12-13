/**
 * Reading-mode code card. Live preview paints the fence as CodeMirror lines;
 * reading view replaces it with the padded `<pre>` card Obsidian renders, so
 * the block owns one box (padding, radius, border, overflow) instead of a
 * stack of line strips.
 */
import { EditorState, type Extension } from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createEditorExtensions, readingExtensions } from "../../src/editor";
import { rebuildPreview } from "../../src/preview/live-preview";
import type { EditorConfig } from "../../src/types";

const DOC = "before\n\n```js\nconst answer = 42;\n```\n\nafter";

const mounted: EditorView[] = [];

function config(overrides: Partial<EditorConfig> = {}): EditorConfig {
  return {
    onFetchLinks: async () => [],
    onFetchTags: async () => [],
    onOpenLink: () => {},
    ...overrides,
  };
}

/** Publish a complete Lezer tree before DOM assertions. CM6's 20 ms parse at
 *  state creation can return a partial tree under full-suite CPU contention,
 *  which leaves the card/window undecorated. */
function forceCompleteParse(view: EditorView): void {
  ensureSyntaxTree(view.state, view.state.doc.length, 10_000);
  view.dispatch({ effects: rebuildPreview.of(null) });
}

function mount(doc: string, extensions: Extension[]) {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const view = new EditorView({
    state: EditorState.create({ doc, extensions }),
    parent,
  });
  forceCompleteParse(view);
  mounted.push(view);
  return view;
}

afterEach(() => {
  for (const view of mounted.splice(0)) {
    const parent = view.dom.parentElement;
    view.destroy();
    parent?.remove();
  }
});

function clipboardSpy() {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
  return writeText;
}

describe("reading-mode code card", () => {
  it("mounts one pre card with the code and no fence lines", () => {
    const view = mount(DOC, readingExtensions({}));
    const card = view.dom.querySelector<HTMLElement>(".cm-code-card");
    expect(card).not.toBeNull();
    expect(card!.querySelector("code")?.className).toBe("language-js");
    expect(card!.textContent).toContain("const answer = 42;");
    expect(card!.textContent).not.toContain("```");
    expect(card!.querySelector(".cm-code-card-copy")).not.toBeNull();
  });

  it("renders the code inside the prose scope within the kernel frame", () => {
    const view = mount(DOC, readingExtensions({}));
    const card = view.dom.querySelector<HTMLElement>(".cm-code-card");
    expect(card).not.toBeNull();
    expect(card!.tagName).toBe("DIV");
    expect(card!.classList.contains("sat-prose")).toBe(true);
    const pre = card!.querySelector("pre");
    expect(pre).not.toBeNull();
    expect(pre!.closest(".sat-prose")).toBe(card);
    // The measured element is the kernel frame around the card; the card
    // root declares no margin of its own and the inner <pre> stays at zero.
    const frame = card!.closest<HTMLElement>(".cm-block-frame");
    expect(frame).not.toBeNull();
    const frameStyle = getComputedStyle(frame!);
    expect(frameStyle.marginTop).toBe("0px");
    expect(frameStyle.marginBottom).toBe("0px");
    expect(getComputedStyle(pre!).marginTop).toBe("0px");
    expect(getComputedStyle(pre!).marginBottom).toBe("0px");
  });

  it("highlights the code with the editor's syntax classes", async () => {
    const view = mount(DOC, readingExtensions({}));
    const card = view.dom.querySelector<HTMLElement>(".cm-code-card");
    expect(card).not.toBeNull();
    await vi.waitFor(() => {
      expect(card!.querySelector("span.sat-syntax-keyword")).not.toBeNull();
    });
    // jsdom leaves var() unresolved; reaching the span with the token
    // declaration (rather than the inherited pre color) is the assertion.
    // A browser resolves it to the token value or the #c678dd fallback.
    const keyword = card!.querySelector<HTMLElement>(
      "span.sat-syntax-keyword",
    )!;
    expect(getComputedStyle(keyword).color).toBe(
      "var(--sat-syntax-keyword, #c678dd)",
    );
  });

  it("copies the code body without the trailing newline", async () => {
    const writeText = clipboardSpy();
    const view = mount(DOC, readingExtensions({}));
    const copy = view.dom.querySelector<HTMLElement>(".cm-code-card-copy");
    expect(copy).not.toBeNull();
    copy!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await vi.waitFor(() => {
      expect(writeText).toHaveBeenCalledWith("const answer = 42;");
    });
  });

  it("keeps a trailing blank line in the card, out of the copy payload", async () => {
    const writeText = clipboardSpy();
    const doc = "before\n\n```js\nconst answer = 42;\n\n```\n\nafter";
    const view = mount(doc, readingExtensions({}));
    const card = view.dom.querySelector<HTMLElement>(".cm-code-card");
    expect(card!.textContent).toContain("const answer = 42;\n");
    card!.querySelector<HTMLElement>(".cm-code-card-copy")!.dispatchEvent(
      new MouseEvent("click", { bubbles: true }),
    );
    await vi.waitFor(() => {
      expect(writeText).toHaveBeenCalledWith("const answer = 42;");
    });
  });

  it("keeps the line-based chrome in live preview", () => {
    const view = mount(DOC, createEditorExtensions(config()));
    expect(view.dom.querySelector(".cm-code-card")).toBeNull();
    expect(view.dom.querySelector(".cm-line.cm-live-code")).not.toBeNull();
  });
});
