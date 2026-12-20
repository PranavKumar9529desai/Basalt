import { afterEach, describe, expect, it } from "vitest";
import {
  completionStatus,
  currentCompletions,
  startCompletion,
} from "@codemirror/autocomplete";
import {
  buildKeymapEditor,
  destroyKeymapEditor,
  dispatchKeyEvent,
} from "../_helpers/keymap-harness";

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
  outline = { headings: ["Heading One"], blocks: ["abc123"] },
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
});

describe("wikilink picker — canonical targets", () => {
  it("uses a vault-relative path without .md for ambiguous notes", async () => {
    const { view } = mount("[[Ma]]", 4, [
      {
        name: "Map.md",
        path: "DSA/Map.md",
        title: "Map",
        folder: "DSA",
        ambiguous: true,
      },
    ]);
    startCompletion(view);
    await settle();
    dispatchKeyEvent(view, "Enter");
    expect(view.state.doc.toString()).toBe("[[DSA/Map]]");
    view.destroy();
  });

  it("adds the trailing slash for folders", async () => {
    const { view } = mount("[[do]]", 4, [
      { name: "docs", path: "docs", type: "folder", title: "docs" },
    ]);
    startCompletion(view);
    await settle();
    dispatchKeyEvent(view, "Enter");
    expect(view.state.doc.toString()).toBe("[[docs/]]");
    view.destroy();
  });

  it("keeps an asset's extension", async () => {
    const { view } = mount("[[Pr]]", 4, [
      {
        name: "Projects.base",
        path: "Projects.base",
        type: "asset",
        title: "Projects.base",
      },
    ]);
    startCompletion(view);
    await settle();
    dispatchKeyEvent(view, "Enter");
    expect(view.state.doc.toString()).toBe("[[Projects.base]]");
    view.destroy();
  });

  it("preserves an existing alias when replacing the target", async () => {
    const { view } = mount("x [[Old|Shown]]", 7, [
      { name: "New.md", path: "New.md" },
    ]);
    startCompletion(view);
    await settle();
    dispatchKeyEvent(view, "Enter");
    expect(view.state.doc.toString()).toBe("x [[New|Shown]]");
    expect(view.state.selection.main.head).toBe(15);
    view.destroy();
  });

  it("offers a create-link row when nothing matches", async () => {
    const { view } = mount("[[Brand New]]", 11, []);
    startCompletion(view);
    await settle();
    const labels = currentCompletions(view.state).map((c) => c.label);
    expect(labels).toContain("Create link “Brand New”");
    dispatchKeyEvent(view, "Enter");
    expect(view.state.doc.toString()).toBe("[[Brand New]]");
    view.destroy();
  });

  it("does not open inside a fenced code block", async () => {
    const { view } = mount("```\n[[No]]\n```", 9);
    startCompletion(view);
    await settle();
    expect(completionStatus(view.state)).toBe(null);
    view.destroy();
  });
});
