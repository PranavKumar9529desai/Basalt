/**
 * The rich-paste bridge reports the text it actually landed. A detached
 * upgrade (image materialization) uses that span to rewrite only the pasted
 * block, never an identical URL that was already in the note.
 */
import { describe, expect, it, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { pasteExtension } from "../../src/input/paste-extension";

const MARKDOWN = "![shot](https://cdn.example.com/shot.png)";

function dispatchPaste(view: EditorView, data: Record<string, string>) {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", {
    value: {
      getData: (type: string) => data[type] ?? "",
      items: [],
    },
  });
  view.contentDOM.dispatchEvent(event);
}

describe("paste extension landed span", () => {
  it("reports the Markdown upgrade's range and text", async () => {
    const onPasteLanded = vi.fn();
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({
      state: EditorState.create({
        doc: "",
        extensions: [
          pasteExtension({
            onPasteHtml: async () => MARKDOWN,
            onPasteLanded,
          }),
        ],
      }),
      parent,
    });

    dispatchPaste(view, {
      "text/plain": "shot",
      "text/html": "<p>shot</p>",
    });

    await vi.waitFor(() => {
      expect(onPasteLanded).toHaveBeenCalled();
    });
    const [span, text] = onPasteLanded.mock.calls[0] as [
      { from: number; to: number },
      string,
    ];
    expect(text).toBe(MARKDOWN);
    expect(view.state.doc.toString()).toBe(MARKDOWN);
    expect(span).toEqual({ from: 0, to: MARKDOWN.length });

    view.destroy();
    parent.remove();
  });

  it("reports the alternative when Paste-As swaps the flavor", async () => {
    const onPasteLanded = vi.fn();
    let resolveChoice: ((id: "plain-text" | null) => void) | undefined;
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({
      state: EditorState.create({
        doc: "",
        extensions: [
          pasteExtension({
            onPasteHtml: async () => MARKDOWN,
            onPasteLanded,
            // Ambiguity needs two distinct flavors and a picker to resolve it.
            onAmbiguousPaste: (_request, resolve) => {
              resolveChoice = resolve;
            },
          }),
        ],
      }),
      parent,
    });

    dispatchPaste(view, {
      "text/plain": "shot",
      "text/html": "<p>shot</p>",
    });
    await vi.waitFor(() => {
      expect(resolveChoice).toBeTypeOf("function");
    });
    onPasteLanded.mockClear();
    resolveChoice?.("plain-text");

    expect(onPasteLanded).toHaveBeenCalledWith(
      { from: 0, to: "shot".length },
      "shot",
    );

    view.destroy();
    parent.remove();
  });
});
