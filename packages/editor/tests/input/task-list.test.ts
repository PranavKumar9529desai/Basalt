import { afterEach, describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

import { createEditorExtensions } from "../../src/editor";
import {
  ensureCompleteParse,
  forceCompleteParse,
} from "../_helpers/force-complete-parse";
import {
  dateEmoji,
  statusAriaLabel,
  statusStyle,
  statusToCheckboxChar,
  TASK_SIGNIFIER_SCHEMA,
  TASK_STATUS_CYCLE,
} from "../../src/input/task-signifier-schema";

const MEDIUM_CODE_POINT = 0x1f53c;
const MEDIUM_GLYPH = String.fromCodePoint(MEDIUM_CODE_POINT);

function mountTaskLine(doc: string) {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const state = EditorState.create({
    doc,
    extensions: createEditorExtensions({}),
  });
  ensureCompleteParse(state);
  const view = new EditorView({ state, parent });
  forceCompleteParse(view);
  return { view, parent };
}

describe("live task list signifiers", () => {
  afterEach(() => document.body.replaceChildren());

  it("renders the canonical medium-priority code point on a task line", () => {
    const { view, parent } = mountTaskLine(`- [ ] Ship ${MEDIUM_GLYPH}`);
    const badge = parent.querySelector<HTMLElement>(".cm-task-priority-badge");
    expect(badge).not.toBeNull();
    expect(
      [...(badge!.textContent ?? "")].map((c) => c.codePointAt(0)),
    ).toEqual([MEDIUM_CODE_POINT]);
    view.destroy();
  });

  it("writes the schema-declared status character when the checkbox is cycled", () => {
    const next = TASK_STATUS_CYCLE[1];
    const { view, parent } = mountTaskLine("- [ ] Ship");
    parent.querySelector<HTMLInputElement>(".cm-task-checkbox-input")!.click();
    expect(view.state.doc.toString()).toBe(
      `- [${statusToCheckboxChar(next)}] Ship`,
    );
    view.destroy();
  });

  it("cycles from the live status after CodeMirror reuses the checkbox DOM", () => {
    const { view, parent } = mountTaskLine("- [ ] Ship");
    const input = parent.querySelector<HTMLInputElement>(
      ".cm-task-checkbox-input",
    )!;
    input.click();
    expect(view.state.doc.toString()).toBe("- [/] Ship");
    expect(
      parent.querySelector<HTMLInputElement>(".cm-task-checkbox-input"),
    ).toBe(input);
    input.click();
    expect(view.state.doc.toString()).toBe("- [x] Ship");
    view.destroy();
  });

  it("keeps unrecognised signifiers in the line when a checkbox is cycled", () => {
    const { view, parent } = mountTaskLine("- [/] Ship 🎉 📅 2024-01-07");
    parent.querySelector<HTMLInputElement>(".cm-task-checkbox-input")!.click();
    expect(view.state.doc.toString()).toBe("- [x] Ship 🎉 📅 2024-01-07");
    view.destroy();
  });

  it("derives the status attribute and aria label from the schema row", () => {
    const { view, parent } = mountTaskLine("- [?] Waiting");
    const box = parent.querySelector<HTMLElement>(".cm-task-checkbox")!;
    const input = parent.querySelector<HTMLInputElement>(
      ".cm-task-checkbox-input",
    )!;
    expect(box.dataset.status).toBe(statusStyle("on_hold"));
    expect(input.getAttribute("aria-label")).toBe(statusAriaLabel("?"));
    view.destroy();
  });

  it("renders date chips with the schema's date glyph", () => {
    const { view, parent } = mountTaskLine("- [ ] Ship 📅 2024-01-07");
    const chips = parent.querySelector<HTMLElement>(".cm-task-inline-chips")!;
    expect(chips.textContent).toContain(dateEmoji("due"));
    view.destroy();
  });

  it("renders every schema priority badge from its canonical emoji", () => {
    for (const row of TASK_SIGNIFIER_SCHEMA.priorities) {
      const { view, parent } = mountTaskLine(`- [ ] Ship ${row.emoji}`);
      const badge = parent.querySelector<HTMLElement>(
        ".cm-task-priority-badge",
      );
      expect([...(badge?.textContent ?? "")].map((c) => c.codePointAt(0))).toEqual(
        [...row.emoji].map((c) => c.codePointAt(0)),
      );
      view.destroy();
    }
  });
});
