/**
 * Obsidian-style two-step Select All in Live Preview: the note body first, the
 * whole file (Properties block included) second. Mounted EditorView tests
 * through the real `createEditorExtensions` stack.
 */
import { afterEach, describe, expect, it } from "vitest";
import { EditorSelection, EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createEditorExtensions } from "../../src/editor";
import { renderModeFacet } from "../../src/preview/render-mode";
import { bodyStart } from "../../src/frontmatter/body-start";
import type { FrontmatterModel, ParseFrontmatterFn } from "../../src/types";
import { isSelected } from "../_helpers/widget-selection";
import {
  ensureCompleteParse,
  forceCompleteParse,
} from "../_helpers/force-complete-parse";
import { dispatchKeyEvent, focusPreview } from "../_helpers/keymap-harness";

/** Mirrors the WASM parser's `fm_bounds` contract: a closer followed by a
 *  newline, else the block is undetectable. */
const stubParser: ParseFrontmatterFn = (
  text: string,
): FrontmatterModel | null => {
  if (!text.startsWith("---\n") || !text.endsWith("\n")) return null;
  const lines = text.split("\n");
  const closeIdx = lines.findIndex(
    (line, i) => i > 0 && (line.trim() === "---" || line.trim() === "..."),
  );
  if (closeIdx < 0) return null;
  const entries: FrontmatterModel["entries"] = [];
  for (let i = 1; i < closeIdx; i++) {
    const match = lines[i].match(/^([a-zA-Z_][\w-]*)(\s*):(.*)$/);
    if (!match) continue;
    const lineStart = lines.slice(0, i).join("\n").length + 1;
    entries.push({
      key: match[1],
      value: { type: "text", value: match[3].trim() },
      keySpan: { start: lineStart, end: lineStart + match[1].length },
      valueSpan: {
        start: lineStart + match[1].length + 1,
        end: lineStart + lines[i].length,
      },
    });
  }
  return {
    entries,
    diagnostics: [],
    blockSpan: { start: 0, end: text.length },
  };
};

function config() {
  return {
    onFetchLinks: async () => [],
    onFetchTags: async () => [],
    onOpenLink: () => {},
    parseFrontmatter: stubParser,
  };
}

const mounted: EditorView[] = [];

function mount(
  doc: string,
  selection: number | { anchor: number; head: number } = doc.length,
  extensions: Extension[] = [],
): EditorView {
  const state = EditorState.create({
    doc,
    selection:
      typeof selection === "number" ? { anchor: selection } : selection,
    extensions: [...createEditorExtensions(config()), ...extensions],
  });
  ensureCompleteParse(state);
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const view = new EditorView({ state, parent });
  forceCompleteParse(view);
  focusPreview(view);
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

function frameFor(view: EditorView, selector: string): HTMLElement {
  const frame = view.dom
    .querySelector(selector)
    ?.closest<HTMLElement>(".cm-block-frame");
  if (!frame) throw new Error(`missing widget frame for ${selector}`);
  return frame;
}

function selectAll(view: EditorView): boolean {
  return dispatchKeyEvent(view, "a", { ctrl: true });
}

const DOC = [
  "---",
  "title: Hello",
  "---",
  "",
  "# Body",
  "",
  "$$",
  "x^2",
  "$$",
  "",
  "Tail",
].join("\n");

describe("two-step Select All in live preview", () => {
  it("selects the body first, then the whole file with Properties selected", () => {
    const view = mount(DOC);
    const bodyFrom = bodyStart(view.state.doc);
    expect(bodyFrom).toBe(DOC.indexOf("# Body"));
    const properties = frameFor(view, ".cm-frontmatter-properties");
    const math = frameFor(view, ".cm-math-block");
    expect(isSelected(properties)).toBe(false);
    expect(isSelected(math)).toBe(false);

    // 1st Mod-a: body only — Properties stays unselected, body widget lights up.
    expect(selectAll(view)).toBe(true);
    expect(view.state.selection.ranges).toHaveLength(1);
    expect(view.state.selection.main.from).toBe(bodyFrom);
    expect(view.state.selection.main.to).toBe(DOC.length);
    expect(isSelected(properties)).toBe(false);
    expect(isSelected(math)).toBe(true);

    // 2nd Mod-a: whole file — Properties joins the selection overlay.
    expect(selectAll(view)).toBe(true);
    expect(view.state.selection.ranges).toHaveLength(1);
    expect(view.state.selection.main.from).toBe(0);
    expect(view.state.selection.main.to).toBe(DOC.length);
    expect(isSelected(properties)).toBe(true);
    expect(isSelected(math)).toBe(true);
  });

  it("collapses multiple ranges onto the body on the first press", () => {
    const view = mount(DOC);
    view.dispatch({
      selection: EditorSelection.create([
        EditorSelection.range(0, 3),
        EditorSelection.range(5, 8),
      ]),
    });
    expect(view.state.selection.ranges.length).toBeGreaterThan(1);
    expect(selectAll(view)).toBe(true);
    expect(view.state.selection.ranges).toHaveLength(1);
    expect(view.state.selection.main.from).toBe(DOC.indexOf("# Body"));
    expect(view.state.selection.main.to).toBe(DOC.length);
  });

  it("Backspace keeps frontmatter after the first press and clears the file after the second", () => {
    const bodyOnly = mount(DOC);
    const bodyFrom = bodyStart(bodyOnly.state.doc);
    expect(selectAll(bodyOnly)).toBe(true);
    expect(dispatchKeyEvent(bodyOnly, "Backspace")).toBe(true);
    expect(bodyOnly.state.doc.toString()).toBe(DOC.slice(0, bodyFrom));
    expect(bodyOnly.state.doc.toString()).toBe("---\ntitle: Hello\n---\n\n");

    const whole = mount(DOC);
    expect(selectAll(whole)).toBe(true);
    expect(selectAll(whole)).toBe(true);
    expect(dispatchKeyEvent(whole, "Backspace")).toBe(true);
    expect(whole.state.doc.toString()).toBe("");
  });

  it("selects the whole document in one step without frontmatter", () => {
    const doc = "plain text\n\n$$\nx^2\n$$\n\ntail";
    const view = mount(doc);
    expect(selectAll(view)).toBe(true);
    expect(view.state.selection.ranges).toHaveLength(1);
    expect(view.state.selection.main.from).toBe(0);
    expect(view.state.selection.main.to).toBe(doc.length);
  });

  it("selects the whole document in one step in source mode", () => {
    const view = mount(DOC, DOC.length, [renderModeFacet.of("source")]);
    expect(selectAll(view)).toBe(true);
    expect(view.state.selection.ranges).toHaveLength(1);
    expect(view.state.selection.main.from).toBe(0);
    expect(view.state.selection.main.to).toBe(DOC.length);
  });

  it("falls through when frontmatter leaves no body", () => {
    const doc = "---\ntitle: Hello\n---\n";
    const view = mount(doc);
    expect(selectAll(view)).toBe(true);
    expect(view.state.selection.ranges).toHaveLength(1);
    expect(view.state.selection.main.from).toBe(0);
    expect(view.state.selection.main.to).toBe(doc.length);
  });
});
