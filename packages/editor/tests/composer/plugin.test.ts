import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { createSuggestionsPlugin } from "../../src/input/suggestions";
import { suggestionProviderList } from "../../src/suggestions/registry";

if (typeof Range !== "undefined" && !Range.prototype.getClientRects) {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
}

function createView(
  onFetchLinks = async () => [],
  onFetchTags = async () => [],
): EditorView {
  return new EditorView({
    state: EditorState.create({
      doc: "text",
      extensions: [
        createSuggestionsPlugin(onFetchLinks, onFetchTags, async () => ({
          headings: [],
          blocks: [],
        })),
      ],
    }),
  });
}

describe("createSuggestionsPlugin", () => {
  it("pre-registers the built-in providers behind one override", () => {
    const view = createView();
    expect(
      suggestionProviderList(view.state).map((provider) => provider.id),
    ).toEqual(["wikilink-continuation", "wikilink-subpath", "wikilink-target", "tag"]);
    view.destroy();
  });

  it("omits providers whose callbacks are absent", () => {
    const view = new EditorView({
      state: EditorState.create({ extensions: [createSuggestionsPlugin()] }),
    });
    expect(suggestionProviderList(view.state)).toEqual([]);
    view.destroy();
  });

  it("lets Tab through when the tooltip is closed", () => {
    let plainTabRan = false;
    const view = new EditorView({
      state: EditorState.create({
        doc: "text",
        extensions: [
          createSuggestionsPlugin(),
          keymap.of([
            {
              key: "Tab",
              run: () => {
                plainTabRan = true;
                return true;
              },
            },
          ]),
        ],
      }),
    });
    const event = new KeyboardEvent("keydown", {
      key: "Tab",
      bubbles: true,
      cancelable: true,
    });
    view.contentDOM.dispatchEvent(event);

    expect(plainTabRan).toBe(true);
    view.destroy();
  });
});
