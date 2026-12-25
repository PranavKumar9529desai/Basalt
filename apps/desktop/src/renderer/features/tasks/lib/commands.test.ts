import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import {
  createEditorExtensionGroups,
  type EditorConfig,
} from "@workspace/editor";
import {
  createCommandService,
  defineCommands,
  type CommandDeclarationServices,
} from "@workspace/commands";
import { taskCommandDeclarations } from "./commands";

const commandService = createCommandService();
const testCommandServices: CommandDeclarationServices = {
  service: commandService,
  keybindings: { register: () => ({ dispose: () => {} }) },
};

const config: EditorConfig = {
  onFetchLinks: async () => [],
  onFetchTags: async () => [],
  onOpenLink: () => {},
  onOpenTag: () => {},
  resolveAsset: () => null,
  runQuery: async () => ({
    columns: [],
    rows: [],
    total: 0,
    elapsedMs: 0,
  }),
  runTasksQuery: async () => ({
    columns: [],
    rows: [],
    total: 0,
    elapsedMs: 0,
  }),
  parseFrontmatter: () => null,
  editFrontmatter: () => {},
};

function buildView(doc: string, anchor: number, head = anchor) {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const groups = createEditorExtensionGroups(config);
  const extensions = [
    ...groups.base,
    ...groups.syntax,
    ...groups.input,
    ...groups.livePreview,
    ...groups.suggestions,
    ...groups.links,
    ...groups.blockWidgets,
  ];
  const view = new EditorView({
    doc,
    parent,
    selection: { anchor, head },
    extensions,
  });
  return { view, parent };
}

describe("tasks:toggle with full real extension group", () => {
  beforeEach(() =>
    defineCommands(taskCommandDeclarations(), testCommandServices),
  );
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("toggles when cursor is at the end of a task line with signifiers", () => {
    // Modal create flow leaves the cursor at the end of the inserted line,
    // which includes signifier text.
    const doc = "- [ ] Buy milk \u{1F4C5}2026-09-12";
    const { view, parent } = buildView(doc, doc.length);
    view.focus();
    commandService.execute("tasks:toggle");
    expect(view.state.doc.toString()).toBe(
      "- [x] Buy milk \u{1F4C5}2026-09-12",
    );
    parent.remove();
  });

  it("syntax tree has TaskMarker at cursor's line in full stack", () => {
    const doc = "- [ ] Buy milk";
    const { view, parent } = buildView(doc, doc.length);
    const line = view.state.doc.lineAt(view.state.selection.main.head);
    const names: string[] = [];
    syntaxTree(view.state).iterate({
      from: line.from,
      to: line.to,
      enter: (n) => {
        names.push(n.type.name);
      },
    });
    expect(names).toContain("TaskMarker");
    parent.remove();
  });

  it("editor:toggle-task toggles the task status on the cursor's line", () => {
    const doc = "- [ ] Buy milk";
    const { view, parent } = buildView(doc, doc.length);
    view.focus();

    expect(commandService.execute("editor:toggle-task")).toBe(true);
    expect(view.state.doc.toString()).toBe("- [x] Buy milk");
    expect(commandService.execute("editor:toggle-task")).toBe(true);
    expect(view.state.doc.toString()).toBe("- [ ] Buy milk");

    parent.remove();
  });

  it("toggles every task line in a multi-line selection", () => {
    const doc = "- [ ] one\n- [x] two\n- [ ] three";
    const { view, parent } = buildView(doc, 0, doc.length);
    view.focus();

    expect(commandService.execute("tasks:toggle")).toBe(true);
    expect(view.state.doc.toString()).toBe("- [x] one\n- [ ] two\n- [x] three");

    parent.remove();
  });

  it("maps done and cancelled to todo, every other status to done", () => {
    const doc = "- [-] one\n- [?] two\n- [/] three";
    const { view, parent } = buildView(doc, 0, doc.length);
    view.focus();

    expect(commandService.execute("tasks:toggle")).toBe(true);
    expect(view.state.doc.toString()).toBe("- [ ] one\n- [x] two\n- [x] three");

    parent.remove();
  });

  it("toggles each unique line once across multiple cursors", () => {
    const doc = "- [ ] one\n- [ ] two\n- [ ] three";
    const { view, parent } = buildView(doc, 0);
    const line = (number: number) => view.state.doc.line(number);
    view.dispatch({
      selection: EditorSelection.create([
        EditorSelection.cursor(line(1).from + 2),
        EditorSelection.cursor(line(1).from + 3),
        EditorSelection.cursor(line(3).from + 2),
      ]),
    });
    view.focus();

    expect(commandService.execute("tasks:toggle")).toBe(true);
    expect(view.state.doc.toString()).toBe("- [x] one\n- [ ] two\n- [x] three");

    parent.remove();
  });

  it("toggles a quoted task through its quote prefix", () => {
    const doc = "> - [ ] quoted";
    const { view, parent } = buildView(doc, doc.length);
    view.focus();

    expect(commandService.execute("tasks:toggle")).toBe(true);
    expect(view.state.doc.toString()).toBe("> - [x] quoted");

    parent.remove();
  });

  it("is unavailable when the selection touches no task line", () => {
    const doc = "plain\n- [ ] task";
    const { view, parent } = buildView(doc, 0);
    view.focus();

    expect(commandService.execute("tasks:toggle")).toBe(false);
    expect(view.state.doc.toString()).toBe(doc);

    parent.remove();
  });

  it("toggles an ordered task through the canonical editor command", () => {
    const doc = "1. [ ] ordered";
    const { view, parent } = buildView(doc, doc.length);
    view.focus();

    expect(commandService.execute("tasks:toggle")).toBe(true);
    expect(view.state.doc.toString()).toBe("1. [x] ordered");

    parent.remove();
  });

  it("is unavailable inside a fenced code block", () => {
    const doc = "```\n- [ ] task\n```";
    const { view, parent } = buildView(doc, doc.indexOf("[ ]") + 1);
    view.focus();

    for (const id of ["tasks:toggle", "tasks:cycle-status", "tasks:postpone"]) {
      expect(commandService.isAvailable(id)).toBe(false);
    }
    expect(commandService.execute("tasks:toggle")).toBe(false);
    expect(view.state.doc.toString()).toBe(doc);

    parent.remove();
  });

  it("is unavailable inside an indented code block", () => {
    const doc = "    - [ ] task";
    const { view, parent } = buildView(doc, 7);
    view.focus();

    expect(commandService.isAvailable("tasks:toggle")).toBe(false);
    expect(view.state.doc.toString()).toBe(doc);

    parent.remove();
  });

  it("is unavailable inside a table row", () => {
    const doc = "h | h\n-- | --\n2. [ ] a | b";
    const { view, parent } = buildView(doc, doc.indexOf("[ ]") + 1);
    view.focus();

    expect(commandService.isAvailable("tasks:toggle")).toBe(false);
    expect(view.state.doc.toString()).toBe(doc);

    parent.remove();
  });
});
