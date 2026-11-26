import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { commandService } from "@workspace/commands";
import { createEditorExtensions } from "@workspace/editor";
import { invoke } from "@workspace/platform";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { editorControllerRegistry } from "../../features/editor";
import { getSetting } from "../../features/settings";
import { useTabsStore } from "../../features/tabs";
import { registerEditorNavInsertCommands } from "./editorNavInsertCommands";

vi.mock("@workspace/platform", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@workspace/platform")>()),
  invoke: vi.fn().mockResolvedValue(undefined),
}));

if (typeof Range !== "undefined" && !Range.prototype.getClientRects) {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
}

const PANE_ID = "editor-nav-test-pane";

function mountActiveEditor(doc: string): EditorView {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const view = new EditorView({
    state: EditorState.create({
      doc,
      extensions: createEditorExtensions({}),
    }),
    parent,
  });
  const fakeController = { getView: () => view } as unknown as Parameters<
    typeof editorControllerRegistry.register
  >[1];
  useTabsStore.setState({ activePaneId: PANE_ID });
  editorControllerRegistry.register(PANE_ID, fakeController);
  return view;
}

describe("editor navigation and insertion commands", () => {
  let view: EditorView;

  beforeEach(() => {
    vi.clearAllMocks();
    registerEditorNavInsertCommands();
    view = mountActiveEditor("# Alpha\n\ntext\n## Beta section\nmore");
  });

  afterEach(() => {
    vi.useRealTimers();
    editorControllerRegistry.unregister(PANE_ID);
    view.destroy();
    document.body.innerHTML = "";
    useTabsStore.setState({ tabs: {}, root: undefined, activePaneId: undefined });
  });

  it("declares every command with readable metadata and a resolvable icon", () => {
    const expected = [
      ["editor:jump-to-heading", "Jump to heading", "Editor"],
      ["editor:insert-date", "Insert current date", "Insert"],
      ["editor:insert-time", "Insert current time", "Insert"],
      ["editor:toggle-readable-line-length", "Toggle readable line length", "Editor"],
      ["editor:toggle-spellcheck", "Toggle spellcheck", "Editor"],
    ] as const;

    const registered = new Map(commandService.getAllCommands().map((c) => [c.id, c]));
    for (const [id, name, category] of expected) {
      const command = registered.get(id);
      expect(command, `${id} is not registered`).toBeDefined();
      expect(command).toMatchObject({ name, category });
      expect(command?.icon, `${id} has no resolvable icon`).toBeDefined();
    }
  });

  it("editor:jump-to-heading offers the active note's headings and jumps to the chosen one", async () => {
    const step = commandService.getPaletteStep("editor:jump-to-heading");
    expect(step?.title).toBe("Jump to heading");
    const options = await step!.loadItems();
    expect(options.map((option) => option.name)).toEqual([
      "Alpha",
      "Beta section",
    ]);

    options[1].onSelect();
    expect(view.state.doc.lineAt(view.state.selection.main.head).text).toBe(
      "## Beta section",
    );
  });

  it("editor:jump-to-heading is unavailable when the active note has no headings", () => {
    editorControllerRegistry.unregister(PANE_ID);
    view.destroy();
    view = mountActiveEditor("just a paragraph");

    expect(commandService.isAvailable("editor:jump-to-heading")).toBe(false);
    expect(commandService.getPaletteStep("editor:jump-to-heading")).toBeUndefined();
  });

  it("editor:insert-date inserts the local date at the cursor", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 5, 7, 15, 5));
    editorControllerRegistry.unregister(PANE_ID);
    view.destroy();
    view = mountActiveEditor("# Alpha\n\n");
    view.dispatch({ selection: { anchor: 9 } });

    expect(commandService.execute("editor:insert-date")).toBe(true);
    expect(view.state.doc.toString()).toBe("# Alpha\n\n2026-06-07");
  });

  it("editor:insert-time inserts the local time at the cursor", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 5, 7, 15, 5));
    editorControllerRegistry.unregister(PANE_ID);
    view.destroy();
    view = mountActiveEditor("# Alpha\n\n");
    view.dispatch({ selection: { anchor: 9 } });

    expect(commandService.execute("editor:insert-time")).toBe(true);
    expect(view.state.doc.toString()).toBe("# Alpha\n\n15:05");
  });

  it("insert commands are unavailable without an active editor", () => {
    editorControllerRegistry.unregister(PANE_ID);

    expect(commandService.isAvailable("editor:insert-date")).toBe(false);
    expect(commandService.execute("editor:insert-date")).toBe(false);
    expect(view.state.doc.toString()).toBe("# Alpha\n\ntext\n## Beta section\nmore");
  });

  it("editor:toggle-readable-line-length toggles the canonical setting and persists it", () => {
    const before = getSetting("readableLineLength");

    expect(commandService.execute("editor:toggle-readable-line-length")).toBe(true);
    expect(getSetting("readableLineLength")).toBe(!before);
    expect(invoke).toHaveBeenCalledWith("set_setting", {
      key: "readableLineLength",
      value: !before,
    });

    commandService.execute("editor:toggle-readable-line-length");
    expect(getSetting("readableLineLength")).toBe(before);
  });

  it("editor:toggle-spellcheck toggles the canonical setting and persists it", () => {
    const before = getSetting("spellcheck");

    expect(commandService.execute("editor:toggle-spellcheck")).toBe(true);
    expect(getSetting("spellcheck")).toBe(!before);
    expect(invoke).toHaveBeenCalledWith("set_setting", {
      key: "spellcheck",
      value: !before,
    });

    commandService.execute("editor:toggle-spellcheck");
    expect(getSetting("spellcheck")).toBe(before);
  });
});
