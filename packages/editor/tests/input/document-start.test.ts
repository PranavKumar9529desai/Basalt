import { afterEach, describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { bodyStart } from "../../src/frontmatter/body-start";
import { moveToBodyStart } from "../../src/input/document-start";
import { renderModeFacet } from "../../src/preview/render-mode";
import {
  buildKeymapEditor,
  destroyKeymapEditor,
  dispatchKeyEvent,
} from "../_helpers/keymap-harness";

const DOC = "---\ntitle: x\n---\n\n# Heading\nbody";

afterEach(destroyKeymapEditor);

describe("document start", () => {
  it("Ctrl+Home stops at the body start", () => {
    const { view } = buildKeymapEditor(DOC, DOC.length);
    const start = bodyStart(view.state.doc);
    expect(start).toBeGreaterThan(0);

    expect(dispatchKeyEvent(view, "Home", { ctrl: true })).toBe(true);
    expect(view.state.selection.main.head).toBe(start);
  });

  it("Ctrl+Shift+Home selects to the body start", () => {
    const { view } = buildKeymapEditor(DOC, DOC.length);
    const start = bodyStart(view.state.doc);

    dispatchKeyEvent(view, "Home", { ctrl: true, shift: true });
    expect(view.state.selection.main.head).toBe(start);
    expect(view.state.selection.main.anchor).toBe(DOC.length);
  });

  it("keeps document start at 0 when there is no frontmatter", () => {
    const doc = "# Heading\nbody";
    const { view } = buildKeymapEditor(doc, doc.length);

    dispatchKeyEvent(view, "Home", { ctrl: true });
    expect(view.state.selection.main.head).toBe(0);
  });

  it("keeps source-mode document start at 0", () => {
    const state = EditorState.create({
      doc: DOC,
      extensions: [renderModeFacet.of("source")],
    });
    const view = new EditorView({ state, parent: document.body });

    expect(moveToBodyStart(view)).toBe(false);
    expect(view.state.selection.main.head).toBe(0);
    view.destroy();
  });
});
