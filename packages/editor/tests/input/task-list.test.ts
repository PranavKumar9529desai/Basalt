import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  SearchQuery,
  openSearchPanel,
  search,
  setSearchQuery,
} from "@codemirror/search";

import { createEditorExtensions, readingExtensions } from "../../src/editor";
import { TASK_CHECKBOX_THEME } from "../../src/input/task-list";
import {
  livePreviewField,
  livePreviewPlugin,
  setPreviewFocus,
} from "../../src/preview/live-preview";
import { renderModeFacet } from "../../src/preview/render-mode";
import {
  createEditorState,
  dumpDecorations,
  ensureCompleteParse,
  forceCompleteParse,
  testMarkdownFixture,
  type DecorationReport,
  type MarkdownFixtureOptions,
} from "../_helpers";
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

function mountReadingTaskLine(doc: string) {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const state = EditorState.create({
    doc,
    extensions: readingExtensions({}),
  });
  ensureCompleteParse(state);
  const view = new EditorView({ state, parent });
  forceCompleteParse(view);
  return { view, parent };
}

/** Full-preview report with the task chrome mounted, like the app surface. */
function taskFixture(
  doc: string,
  opts: MarkdownFixtureOptions = {},
): ReturnType<typeof testMarkdownFixture> {
  return testMarkdownFixture(doc, {
    ...opts,
    extensions: [TASK_CHECKBOX_THEME, ...(opts.extensions ?? [])],
  });
}

function checkboxReplaces(report: DecorationReport) {
  return report.replaces.filter((entry) => entry.widget === "TaskCheckboxWidget");
}

/** Task checkbox widgets currently held by the block field, read straight off
 *  the state so selection-driven invalidation is exercised, not a fresh build. */
function fieldCheckboxCount(state: EditorState): number {
  let count = 0;
  state
    .field(livePreviewField)
    .blockDecorations.between(0, state.doc.length, (_from, _to, deco) => {
      const widget = deco.spec.widget as
        | { constructor?: { name?: string } }
        | undefined;
      if (widget?.constructor?.name === "TaskCheckboxWidget") count += 1;
    });
  return count;
}

/** Open the find panel (the highlighter paints only then) and set a query. */
function withSearch(state: EditorState, query: string): EditorState {
  const view = new EditorView({ state });
  openSearchPanel(view);
  view.dispatch({
    effects: setSearchQuery.of(new SearchQuery({ search: query })),
  });
  const next = view.state;
  view.destroy();
  return next;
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

  it("refreshes date chip labels when the calendar day changes", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2024, 5, 1, 12));
      const first = mountTaskLine("- [ ] Ship 📅 2024-01-07");
      const firstChips = first.parent.querySelector<HTMLElement>(
        ".cm-task-inline-chips",
      )!;
      expect(firstChips.textContent).toContain("Jan 7");
      expect(firstChips.textContent).not.toContain("2024");
      expect(
        first.parent.querySelector(".cm-task-date-chip-overdue"),
      ).not.toBeNull();
      first.view.destroy();
      document.body.replaceChildren();

      vi.setSystemTime(new Date(2025, 5, 1, 12));
      const second = mountTaskLine("- [ ] Ship 📅 2024-01-07");
      const secondChips = second.parent.querySelector<HTMLElement>(
        ".cm-task-inline-chips",
      )!;
      expect(secondChips.textContent).toContain("Jan 7, 2024");
      second.view.destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("renders every schema priority badge from its canonical emoji", () => {
    for (const row of TASK_SIGNIFIER_SCHEMA.priorities) {
      const { view, parent } = mountTaskLine(`- [ ] Ship ${row.emoji}`);
      const badge = parent.querySelector<HTMLElement>(
        ".cm-task-priority-badge",
      );
      expect(
        [...(badge?.textContent ?? "")].map((c) => c.codePointAt(0)),
      ).toEqual([...row.emoji].map((c) => c.codePointAt(0)));
      view.destroy();
    }
  });

  it("keeps the checkbox rendered and the selection put when clicked", () => {
    const { view, parent } = mountTaskLine("- [ ] Ship");
    const input = parent.querySelector<HTMLInputElement>(
      ".cm-task-checkbox-input",
    )!;
    const before = view.state.selection.main;
    input.click();
    expect(parent.querySelector(".cm-task-checkbox")).not.toBeNull();
    expect(view.state.selection.main.eq(before)).toBe(true);
    // The marker stays replaced by the widget; raw `[x]` does not leak.
    expect(parent.textContent).not.toContain("[x]");
    view.destroy();
  });

  it("renders the checkbox on a reading-mode surface", () => {
    const { view, parent } = mountReadingTaskLine("- [ ] Ship");
    expect(parent.querySelector(".cm-task-checkbox")).not.toBeNull();
    view.destroy();
  });

  it("reveals the raw marker under the caret and re-renders the checkbox when it leaves", () => {
    const { view, parent } = mountTaskLine("- [ ] Ship");
    view.dispatch({ effects: setPreviewFocus.of(true) });
    expect(parent.querySelector(".cm-task-checkbox")).not.toBeNull();

    view.dispatch({ selection: { anchor: 3 } });
    expect(parent.querySelector(".cm-task-checkbox")).toBeNull();
    expect(parent.textContent).toContain("[ ]");

    view.dispatch({ selection: { anchor: view.state.doc.length } });
    expect(parent.querySelector(".cm-task-checkbox")).not.toBeNull();
    view.destroy();
  });
});

describe("task markers through the single preview walk", () => {
  it("renders the checkbox in live preview", () => {
    const { report } = taskFixture("- [ ] Ship", { selection: 0 });
    expect(checkboxReplaces(report)).toEqual([
      {
        from: 2,
        to: 5,
        widget: "TaskCheckboxWidget",
        hidden: false,
        block: false,
        atomic: false,
      },
    ]);
  });

  it("keeps the checkbox rendered in reading mode with the caret on the marker", () => {
    const { report } = taskFixture("- [ ] Ship", {
      selection: 3,
      renderMode: "reading",
    });
    expect(checkboxReplaces(report)).toHaveLength(1);
  });

  it("reveals the raw marker under a focused caret and re-renders it when the caret leaves", () => {
    const { state } = taskFixture("- [ ] Ship", { selection: 0 });
    const focused = state.update({ effects: setPreviewFocus.of(true) }).state;
    expect(fieldCheckboxCount(focused)).toBe(1);

    const inside = focused.update({ selection: { anchor: 3 } }).state;
    expect(fieldCheckboxCount(inside)).toBe(0);
    // The walk itself agrees: the marker is raw source, not a widget.
    expect(checkboxReplaces(dumpDecorations(inside))).toHaveLength(0);

    const away = inside.update({
      selection: { anchor: inside.doc.length },
    }).state;
    expect(fieldCheckboxCount(away)).toBe(1);
  });

  it("keeps the checkbox in a blurred pane even with the caret on the marker", () => {
    const { report } = taskFixture("- [ ] Ship", {
      selection: 3,
      focused: false,
    });
    expect(checkboxReplaces(report)).toHaveLength(1);
  });

  it("reveals the raw marker for an active search hit", () => {
    const doc = "- [x] Ship";
    let state = createEditorState(doc, {
      selection: doc.length,
      extensions: [livePreviewPlugin, search()],
    });
    state = withSearch(state, "x");
    const report = dumpDecorations(state);
    expect(checkboxReplaces(report)).toHaveLength(0);

    // A hit outside the marker leaves the checkbox rendered.
    const awayDoc = "- [x] Ship tail";
    let other = createEditorState(awayDoc, {
      selection: 0,
      extensions: [livePreviewPlugin, search()],
    });
    other = withSearch(other, "tail");
    expect(checkboxReplaces(dumpDecorations(other))).toHaveLength(1);
  });

  it("renders raw source without task decorations in source mode", () => {
    const { report } = taskFixture("- [ ] Ship", {
      extensions: [renderModeFacet.of("source")],
    });
    expect(report.replaces).toHaveLength(0);
    expect(report.marks).toHaveLength(0);
    expect(report.lineClasses).toHaveLength(0);
  });

  it("marks done and cancelled tasks struck-through", () => {
    for (const marker of ["x", "-"]) {
      const doc = `- [${marker}] Ship`;
      const { report } = taskFixture(doc, { selection: 0 });
      expect(report.marks).toContainEqual({
        from: 5,
        to: doc.length,
        class: "cm-task-done",
      });
    }
  });

  it("places the signifier chip run at the end of the line", () => {
    const doc = "- [ ] Ship 📅 2024-01-07 #tag";
    const { report } = taskFixture(doc, { selection: 0 });
    expect(report.replaces).toContainEqual({
      from: doc.length,
      to: doc.length,
      widget: "InlineChipWidget",
      hidden: false,
      block: false,
      atomic: false,
    });
  });

  it("keeps the chips while the marker itself is revealed", () => {
    const doc = "- [ ] Ship 📅 2024-01-07";
    const { report } = taskFixture(doc, { selection: 3 });
    expect(checkboxReplaces(report)).toHaveLength(0);
    expect(report.replaces.some((entry) => entry.widget === "InlineChipWidget")).toBe(
      true,
    );
  });
});
