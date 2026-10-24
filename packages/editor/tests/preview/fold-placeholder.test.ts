import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { codeFolding, foldEffect } from "@codemirror/language";
import { BASE_EDITOR_THEME } from "../../src/styling/base";

describe("folded-section placeholder", () => {
  it("uses the editor theme instead of CM's light #eee default", () => {
    const state = EditorState.create({
      doc: "# Heading\n\nbody",
      extensions: [...BASE_EDITOR_THEME, codeFolding()],
    });
    const view = new EditorView({ state, parent: document.body });
    view.dispatch({ effects: foldEffect.of({ from: 0, to: 9 }) });

    const placeholder = view.dom.querySelector<HTMLElement>(
      ".cm-foldPlaceholder",
    );
    expect(placeholder).not.toBeNull();
    const background = getComputedStyle(placeholder!).backgroundColor;
    expect(background).not.toBe("rgb(238, 238, 238)");
    view.destroy();
  });
});
