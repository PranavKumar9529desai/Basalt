/**
 * Enter-based code-fence sealing (Obsidian-style).
 *
 * Enter at the end of an unclosed opening fence line (` ``` ` / ` ```python `)
 * seals the block: blank content line + closing fence, caret on the content
 * line. Existing pairs and caret-mid-line are left untouched (jsdom has no
 * contenteditable fallback, so a rejected Enter makes no change at all).
 */
import { afterEach, describe, expect, it } from "vitest";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorView, keymap } from "@codemirror/view";
import { fencesKeymap } from "../../src/input/fences";

function buildView(doc: string, anchor: number) {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const view = new EditorView({
    doc,
    parent,
    selection: { anchor },
    extensions: [markdown({ base: markdownLanguage }), keymap.of(fencesKeymap)],
  });
  return { view, parent };
}

function pressEnter(view: EditorView) {
  view.focus();
  view.contentDOM.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
  );
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("fencesKeymap", () => {
  it("seals a bare opening fence on Enter, caret on the blank content line", () => {
    const { view } = buildView("```", 3);
    pressEnter(view);
    expect(view.state.doc.toString()).toBe("```\n\n```");
    expect(view.state.selection.main.head).toBe(4);
    view.destroy();
  });

  it("seals a language-tagged opening fence without moving the tag", () => {
    const { view } = buildView("```python", 9);
    pressEnter(view);
    expect(view.state.doc.toString()).toBe("```python\n\n```");
    expect(view.state.selection.main.head).toBe(10);
    view.destroy();
  });

  it("seals a space-separated tagged fence too", () => {
    const { view } = buildView("``` js", 6);
    pressEnter(view);
    expect(view.state.doc.toString()).toBe("``` js\n\n```");
    expect(view.state.selection.main.head).toBe(7);
    view.destroy();
  });

  it("seals when the fence line already has a following line", () => {
    const { view } = buildView("```python\nhello, world", 9);
    pressEnter(view);
    expect(view.state.doc.toString()).toBe("```python\n\n```\nhello, world");
    expect(view.state.selection.main.head).toBe(10);
    view.destroy();
  });

  it("does not re-seal when a closing fence already exists below", () => {
    const { view } = buildView("```python\ncode\n```", 9);
    pressEnter(view);
    expect(view.state.doc.toString()).toBe("```python\ncode\n```");
    view.destroy();
  });

  it("does not seal a line that closes an existing pair", () => {
    const { view } = buildView("```\ndeep\n```", 12);
    pressEnter(view);
    expect(view.state.doc.toString()).toBe("```\ndeep\n```");
    view.destroy();
  });

  it("does not seal when the caret is mid-line", () => {
    const { view } = buildView("```python", 5);
    pressEnter(view);
    expect(view.state.doc.toString()).toBe("```python");
    view.destroy();
  });

  it("does not seal a non-fence line", () => {
    const { view } = buildView("plain text", 10);
    pressEnter(view);
    expect(view.state.doc.toString()).toBe("plain text");
    view.destroy();
  });
});
