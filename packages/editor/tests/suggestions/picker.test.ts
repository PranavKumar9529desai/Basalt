import { afterEach, describe, expect, it } from "vitest";
import {
  completionStatus,
  currentCompletions,
  selectedCompletionIndex,
  startCompletion,
} from "@codemirror/autocomplete";
import {
  buildKeymapEditor,
  destroyKeymapEditor,
  dispatchKeyEvent,
} from "../_helpers/keymap-harness";
import { typeInput } from "../_helpers/input-handler";
import type { NoteOutline } from "../../src/preview/outline";

afterEach(destroyKeymapEditor);

const settle = () => new Promise((resolve) => setTimeout(resolve, 120));

function mount(
  doc: string,
  pos: number,
  links: Array<{
    name: string;
    path: string;
    type?: "note" | "folder" | "asset";
    title?: string;
    folder?: string;
    ambiguous?: boolean;
  }> = [{ name: "Note.md", path: "Note.md" }],
  outline: NoteOutline = {
    headings: ["Heading One"],
    headingPaths: ["Heading One"],
    blocks: ["abc123"],
  },
) {
  return buildKeymapEditor(doc, pos, undefined, {
    onFetchLinks: async () => links,
    onFetchNoteOutline: async () => outline,
  });
}

describe("wikilink picker — Enter", () => {
  it("accepts the selected target inside auto-paired brackets and closes the picker", async () => {
    const { view } = mount("See [[No]]", 8);
    startCompletion(view);
    await settle();
    expect(completionStatus(view.state)).toBe("active");
    expect(dispatchKeyEvent(view, "Enter")).toBe(true);
    expect(view.state.doc.toString()).toBe("See [[Note]]");
    expect(view.state.selection.main.head).toBe(12);
    expect(completionStatus(view.state)).toBe(null);
    view.destroy();
  });

  it("handles an unpaired query and commits after the closing brackets", async () => {
    const { view } = mount("See [[No", 8);
    startCompletion(view);
    await settle();
    dispatchKeyEvent(view, "Enter");
    expect(view.state.doc.toString()).toBe("See [[Note]]");
    expect(view.state.selection.main.head).toBe(12);
    view.destroy();
  });

  it("treats a mouse click on a row like Enter", async () => {
    const { view } = mount("[[No]]", 4);
    startCompletion(view);
    await settle();
    const option = document.querySelector(".cm-tooltip-autocomplete li");
    expect(option).not.toBeNull();
    option!.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
    );
    expect(view.state.doc.toString()).toBe("[[Note]]");
    expect(view.state.selection.main.head).toBe(8);
    expect(completionStatus(view.state)).toBe(null);
    view.destroy();
  });
});

describe("wikilink picker — Tab continuation", () => {
  it("inserts inside the brackets, reopens continuation choices, and can add a heading", async () => {
    const { view } = mount("See [[No]]", 8);
    startCompletion(view);
    await settle();
    expect(dispatchKeyEvent(view, "Tab")).toBe(true);
    expect(view.state.doc.toString()).toBe("See [[Note]]");
    expect(view.state.selection.main.head).toBe(10);
    await settle();
    expect(completionStatus(view.state)).toBe("active");
    const labels = currentCompletions(view.state).map((c) => c.label);
    expect(labels).toEqual([
      "#Heading One",
      "#^abc123",
      "| Alias / display text",
    ]);
    dispatchKeyEvent(view, "Enter");
    expect(view.state.doc.toString()).toBe("See [[Note#Heading One]]");
    expect(view.state.selection.main.head).toBe(view.state.doc.length);
    view.destroy();
  });

  it("keeps the caret before ]] and supports adding an alias", async () => {
    const { view } = mount("[[No]]", 4, undefined, {
      headings: [],
      headingPaths: [],
      blocks: [],
    });
    startCompletion(view);
    await settle();
    dispatchKeyEvent(view, "Tab");
    expect(view.state.doc.toString()).toBe("[[Note]]");
    expect(view.state.selection.main.head).toBe(6);
    await settle();
    dispatchKeyEvent(view, "Enter");
    expect(view.state.doc.toString()).toBe("[[Note|]]");
    expect(view.state.selection.main.head).toBe(7);
    view.destroy();
  });

  it("advances a subpath row into the alias stage", async () => {
    const { view } = mount("[[No]]", 4);
    startCompletion(view);
    await settle();
    dispatchKeyEvent(view, "Tab");
    await settle();
    dispatchKeyEvent(view, "Tab");
    expect(view.state.doc.toString()).toBe("[[Note#Heading One|]]");
    expect(view.state.selection.main.head).toBe(19);
    view.destroy();
  });

  it("does not fold a new heading into an existing subpath on Tab", async () => {
    const { view } = mount("[[Note#Old]]", 5);
    startCompletion(view);
    await settle();
    expect(dispatchKeyEvent(view, "Tab")).toBe(true);
    expect(view.state.doc.toString()).toBe("[[Note#Old]]");
    await settle();
    // The reopened picker owns the subpath range: accepting a heading
    // replaces the old one instead of appending `#Old`.
    dispatchKeyEvent(view, "ArrowDown");
    dispatchKeyEvent(view, "Enter");
    expect(view.state.doc.toString()).toBe("[[Note#Heading One]]");
    view.destroy();
  });

  it("Tab then Enter on a link with a subpath replaces only the target segment", async () => {
    const { view } = mount("[[Old#Head]]", 4, [
      { name: "New.md", path: "New.md" },
    ]);
    startCompletion(view);
    await settle();
    expect(dispatchKeyEvent(view, "Tab")).toBe(true);
    expect(view.state.doc.toString()).toBe("[[New#Head]]");
    await settle();
    dispatchKeyEvent(view, "ArrowDown");
    dispatchKeyEvent(view, "Enter");
    expect(view.state.doc.toString()).toBe("[[New#Heading One]]");
    view.destroy();
  });

  it("writes the cleaned heading path, not the raw heading text", async () => {
    const { view } = mount("[[No]]", 4, undefined, {
      headings: ["C# sharp | note"],
      headingPaths: ["C sharp note"],
      blocks: [],
    });
    startCompletion(view);
    await settle();
    dispatchKeyEvent(view, "Tab");
    await settle();
    expect(currentCompletions(view.state).map((c) => c.label)).toContain(
      "#C sharp note",
    );
    dispatchKeyEvent(view, "Enter");
    expect(view.state.doc.toString()).toBe("[[Note#C sharp note]]");
    view.destroy();
  });
});

describe("wikilink picker — | acceptance", () => {
  it("accepts the selected target, opens the alias and keeps the caret before ]]", async () => {
    const { view } = mount("[[No]]", 4);
    startCompletion(view);
    await settle();
    expect(typeInput(view, "|")).toBe(true);
    expect(view.state.doc.toString()).toBe("[[Note|]]");
    expect(view.state.selection.main.head).toBe(7);
    expect(completionStatus(view.state)).toBe(null);
    view.destroy();
  });

  it("accepts a highlighted subpath and opens the alias", async () => {
    const { view } = mount("[[Note#he]]", 9);
    startCompletion(view);
    await settle();
    expect(typeInput(view, "|")).toBe(true);
    expect(view.state.doc.toString()).toBe("[[Note#Heading One|]]");
    expect(view.state.selection.main.head).toBe(19);
    view.destroy();
  });

  it("falls through literally when no popup is open", async () => {
    const { view } = mount("[[No]]", 4);
    expect(typeInput(view, "|")).toBe(false);
    expect(view.state.doc.toString()).toBe("[[No|]]");
    view.destroy();
  });

  it("falls through literally on the create row", async () => {
    const { view } = mount("[[Brand New]]", 11, []);
    startCompletion(view);
    await settle();
    expect(typeInput(view, "|")).toBe(false);
    expect(view.state.doc.toString()).toBe("[[Brand New|]]");
    view.destroy();
  });

  it("does not insert a second pipe when an alias already exists", async () => {
    const { view } = mount("[[Old|Shown]]", 5, [
      { name: "New.md", path: "New.md" },
    ]);
    startCompletion(view);
    await settle();
    expect(typeInput(view, "|")).toBe(true);
    expect(view.state.doc.toString()).toBe("[[New|Shown]]");
    expect(view.state.selection.main.head).toBe(5);
    view.destroy();
  });
});

describe("wikilink picker — # and ^ advance", () => {
  it("accepts the target on # and reopens on the subpath stage", async () => {
    const { view } = mount("[[No]]", 4);
    startCompletion(view);
    await settle();
    expect(dispatchKeyEvent(view, "#")).toBe(true);
    expect(view.state.doc.toString()).toBe("[[Note#]]");
    expect(view.state.selection.main.head).toBe(7);
    await settle();
    expect(completionStatus(view.state)).toBe("active");
    expect(selectedCompletionIndex(view.state)).toBeNull();
    expect(currentCompletions(view.state).map((c) => c.label)).toContain(
      "#Heading One",
    );
    dispatchKeyEvent(view, "ArrowDown");
    dispatchKeyEvent(view, "Enter");
    expect(view.state.doc.toString()).toBe("[[Note#Heading One]]");
    view.destroy();
  });

  it("accepts the target on ^ and reopens with block choices", async () => {
    const { view } = mount("[[No]]", 4);
    startCompletion(view);
    await settle();
    expect(dispatchKeyEvent(view, "^")).toBe(true);
    expect(view.state.doc.toString()).toBe("[[Note#^]]");
    expect(view.state.selection.main.head).toBe(8);
    await settle();
    expect(currentCompletions(view.state).map((c) => c.label)).toContain(
      "#^abc123",
    );
    view.destroy();
  });
});

describe("wikilink picker — staged rules", () => {
  it("has no preselected row for an empty query and Enter commits nothing", async () => {
    const { view } = mount("[[", 2);
    startCompletion(view);
    await settle();
    expect(completionStatus(view.state)).toBe("active");
    expect(selectedCompletionIndex(view.state)).toBeNull();
    expect(dispatchKeyEvent(view, "Enter")).toBe(true);
    expect(view.state.doc.toString()).toBe("[[");
    view.destroy();
  });

  it("shows the create row only when nothing matches", async () => {
    const matched = mount("[[No]]", 4);
    startCompletion(matched.view);
    await settle();
    expect(
      currentCompletions(matched.view.state).map((c) => c.label),
    ).not.toContain("Create link “No”");
    matched.view.destroy();

    const empty = mount("[[No]]", 4, []);
    startCompletion(empty.view);
    await settle();
    expect(
      currentCompletions(empty.view.state).map((c) => c.label),
    ).toContain("Create link “No”");
    empty.view.destroy();
  });

  it("Shift+Enter links the raw query even when matches exist", async () => {
    const { view } = mount("[[Brand New]]", 11);
    startCompletion(view);
    await settle();
    expect(currentCompletions(view.state).length).toBeGreaterThan(0);
    expect(dispatchKeyEvent(view, "Enter", { shift: true })).toBe(true);
    expect(view.state.doc.toString()).toBe("[[Brand New]]");
    expect(completionStatus(view.state)).toBe(null);
    view.destroy();
  });

  it("replacing the target preserves an existing subpath", async () => {
    const { view } = mount("[[Old#Head]]", 4, [
      { name: "New.md", path: "New.md" },
    ]);
    startCompletion(view);
    await settle();
    dispatchKeyEvent(view, "Enter");
    expect(view.state.doc.toString()).toBe("[[New#Head]]");
    view.destroy();
  });
});

describe("wikilink picker — IME composition", () => {
  const compose = (view: ReturnType<typeof mount>["view"], type: "start" | "end") =>
    view.contentDOM.dispatchEvent(
      new CompositionEvent(`composition${type}`, { bubbles: true }),
    );

  it("guards Enter while composing", async () => {
    const { view } = mount("[[No]]", 4);
    startCompletion(view);
    await settle();
    compose(view, "start");
    dispatchKeyEvent(view, "Enter");
    expect(view.state.doc.toString()).not.toContain("Note");
    compose(view, "end");
    view.destroy();
  });

  it("keeps | literal while composing", async () => {
    const { view } = mount("[[No]]", 4);
    startCompletion(view);
    await settle();
    compose(view, "start");
    typeInput(view, "|");
    expect(view.state.doc.toString()).toBe("[[No|]]");
    compose(view, "end");
    view.destroy();
  });
});
