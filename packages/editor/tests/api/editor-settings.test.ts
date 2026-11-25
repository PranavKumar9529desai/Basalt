import { describe, expect, it } from "vitest";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  DEFAULT_EDITOR_SETTINGS,
  editorSettingsCompartment,
  editorSettingsExtensions,
} from "../../src/editor-settings";

function stateWith(settings = DEFAULT_EDITOR_SETTINGS) {
  return EditorState.create({
    doc: "hello\nworld",
    extensions: [
      editorSettingsCompartment.of(editorSettingsExtensions(settings)),
    ],
  });
}

describe("editor settings extensions", () => {
  it("applies tab size and indent unit", () => {
    expect(stateWith({ ...DEFAULT_EDITOR_SETTINGS, tabSize: "2" }).tabSize).toBe(
      2,
    );
    expect(stateWith({ ...DEFAULT_EDITOR_SETTINGS, tabSize: "4" }).tabSize).toBe(
      4,
    );
    expect(
      stateWith({ ...DEFAULT_EDITOR_SETTINGS, tabSize: "tab" }).tabSize,
    ).toBe(4);
  });

  it("reconfigures inside a nested (mode) compartment", () => {
    const outer = new Compartment();
    const state = EditorState.create({
      doc: "hello",
      extensions: [
        outer.of([
          editorSettingsCompartment.of(
            editorSettingsExtensions(DEFAULT_EDITOR_SETTINGS),
          ),
        ]),
      ],
    });
    const next = state.update({
      effects: editorSettingsCompartment.reconfigure(
        editorSettingsExtensions({
          ...DEFAULT_EDITOR_SETTINGS,
          tabSize: "4",
        }),
      ),
    }).state;
    expect(next.tabSize).toBe(4);
  });

  it("adds and removes the line-number gutter through the compartment", () => {
    const view = new EditorView({
      state: stateWith({ ...DEFAULT_EDITOR_SETTINGS, showLineNumbers: true }),
      parent: document.body,
    });
    expect(view.dom.querySelector(".cm-lineNumbers")).not.toBeNull();

    view.dispatch({
      effects: editorSettingsCompartment.reconfigure(
        editorSettingsExtensions({
          ...DEFAULT_EDITOR_SETTINGS,
          showLineNumbers: false,
        }),
      ),
    });
    expect(view.state.tabSize).toBe(2);
    expect(view.dom.querySelector(".cm-lineNumbers")).toBeNull();
    view.destroy();
  });

  it("defaults spellcheck to true and reconfigures contentDOM attribute live", () => {
    expect(DEFAULT_EDITOR_SETTINGS.spellcheck).toBe(true);
    const view = new EditorView({
      state: stateWith(DEFAULT_EDITOR_SETTINGS),
      parent: document.body,
    });
    expect(view.contentDOM.getAttribute("spellcheck")).toBe("true");

    view.dispatch({
      effects: editorSettingsCompartment.reconfigure(
        editorSettingsExtensions({
          ...DEFAULT_EDITOR_SETTINGS,
          spellcheck: false,
        }),
      ),
    });
    expect(view.contentDOM.getAttribute("spellcheck")).toBe("false");
    view.destroy();
  });
});
