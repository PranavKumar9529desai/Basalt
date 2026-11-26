/**
 * Find & Replace commands (Phase 3): editor:find / editor:replace resolve the
 * ACTIVE editor at execution time and open the CM6 search panel. The
 * keybinding manifest rebinds Cmd+F (editor-scoped now, Obsidian parity) and
 * adds Cmd+Shift+F as the global-search entry + Cmd+H for replace.
 */
import { foldedRanges } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createEditorExtensions, extractContextMenuState } from "@workspace/editor";
import { buildContextMenuTree, commandService, type MenuItemNode } from "@workspace/commands";
import { keybindingService } from "@workspace/keybindings";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useTabsStore } from "../../features/tabs";
import { getSetting } from "../../features/settings";
import { editorControllerRegistry } from "../../features/editor";
import { resolveActiveController } from "../actions/activeEditor";
import "./editorCommands"; // side-effect: registers commands + key actions

// jsdom lacks Range layout; CodeMirror's coordinate scans call getClientRects.
if (typeof Range !== "undefined" && !Range.prototype.getClientRects) {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
}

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
  useTabsStore.setState({ activePaneId: "search-test-pane" });
  editorControllerRegistry.register("search-test-pane", fakeController);
  return view;
}

describe("editor:find / editor:replace", () => {
  let view: EditorView;

  beforeEach(() => {
    view = mountActiveEditor("alpha beta\nsecond alpha");
  });

  afterEach(() => {
    editorControllerRegistry.unregister("search-test-pane");
    view.destroy();
    document.body.innerHTML = "";
    (document.activeElement as HTMLElement | null)?.blur?.();
    useTabsStore.setState({
      tabs: {},
      root: undefined,
      activePaneId: undefined,
    });
  });

  it("editor:find opens the find-only panel on the active editor", () => {
    expect(resolveActiveController()?.getView()).toBe(view);
    expect(view.dom.querySelector(".basalt-find")).toBeNull();

    commandService.execute("editor:find");

    const panel = view.dom.querySelector<HTMLDivElement>(".basalt-find");
    expect(panel).not.toBeNull();
    expect(
      panel?.querySelector<HTMLElement>(".basalt-find-replace")?.hidden,
    ).toBe(true);
  });

  it("editor:replace opens the panel with the replace row revealed and focused", () => {
    commandService.execute("editor:replace");

    const panel = view.dom.querySelector<HTMLDivElement>(".basalt-find");
    expect(panel).not.toBeNull();
    const replace = panel?.querySelector<HTMLInputElement>(
      '.basalt-find-input[name="replace"]',
    );
    expect(replace).not.toBeNull();
    expect(document.activeElement).toBe(replace);
  });

  it("find stays executable while its own panel has focus", () => {
    expect(commandService.execute("editor:find")).toBe(true);
    const input =
      view.dom.querySelector<HTMLInputElement>(".basalt-find-input");
    expect(input).not.toBeNull();
    input?.focus();

    expect(commandService.execute("editor:find")).toBe(true);
    expect(document.activeElement).toBe(input);
  });

  it("keybinding manifest: Cmd+F → editor:find when editor focused", () => {
    const binding = keybindingService.bindingForCommand("editor:find");
    expect(binding?.key).toBe("CmdOrCtrl+F");
    expect(binding?.when).toBe("editorFocused");
  });

  it("keybinding manifest: Cmd+Shift+F → global search, Cmd+H → replace", () => {
    expect(keybindingService.bindingForCommand("search:open")?.key).toBe(
      "CmdOrCtrl+Shift+F",
    );
    const replace = keybindingService.bindingForCommand("editor:replace");
    expect(replace?.key).toBe("CmdOrCtrl+H");
    expect(replace?.when).toBe("editorFocused");
  });

  it("blocks editor commands when active tab is in reading mode", () => {
    useTabsStore.setState({
      tabs: {
        "tab-1": {
          id: "tab-1",
          path: "notes/a.md",
          title: "A",
          viewType: "markdown",
          viewMode: "reading",
          isPinned: false,
          isDirty: false,
          createdAt: Date.now(),
          lastAccessedAt: Date.now(),
        },
      },
      root: {
        id: "search-test-pane",
        type: "leaf",
        tabGroup: {
          id: "g1",
          tabIds: ["tab-1"],
          activeTabId: "tab-1",
        },
      },
      activePaneId: "search-test-pane",
    });

    commandService.execute("editor:bold");
    // Document must not be modified in reading mode
    expect(view.state.doc.toString()).toBe("alpha beta\nsecond alpha");
  });

  it("toggles the line-number setting from the palette", () => {
    const before = getSetting("showLineNumbers");
    commandService.execute("editor:toggle-line-numbers");
    expect(getSetting("showLineNumbers")).toBe(!before);
    commandService.execute("editor:toggle-line-numbers");
    expect(getSetting("showLineNumbers")).toBe(before);
  });

  it("hides guarded commands from the palette in reading mode", () => {
    useTabsStore.setState({
      tabs: {
        "tab-1": {
          id: "tab-1",
          path: "notes/a.md",
          title: "A",
          viewType: "markdown",
          viewMode: "reading",
          isPinned: false,
          isDirty: false,
          createdAt: Date.now(),
          lastAccessedAt: Date.now(),
        },
      },
      root: {
        id: "search-test-pane",
        type: "leaf",
        tabGroup: {
          id: "g1",
          tabIds: ["tab-1"],
          activeTabId: "tab-1",
        },
      },
      activePaneId: "search-test-pane",
    });

    const ids = commandService.getCommands().map((c) => c.id);
    expect(ids).not.toContain("editor:bold");
    expect(ids).toContain("editor:find");
    expect(ids).toContain("editor:copy");
  });

  it("blocks editor commands when focus is in an input outside CodeMirror", () => {
    const titleInput = document.createElement("input");
    titleInput.setAttribute("data-note-title", "true");
    document.body.appendChild(titleInput);
    titleInput.focus();

    commandService.execute("editor:bold");
    // Document must not be modified when focus is in note title input
    expect(view.state.doc.toString()).toBe("alpha beta\nsecond alpha");

    titleInput.remove();
  });

  it("blocks editor commands when focus is in an input inside view.dom (e.g. search or frontmatter)", () => {
    const innerInput = document.createElement("input");
    view.dom.appendChild(innerInput);
    innerInput.focus();

    commandService.execute("editor:bold");
    expect(view.state.doc.toString()).toBe("alpha beta\nsecond alpha");

    innerInput.remove();
  });
  it("editor:follow-link triggers handleOpenLink for link under cursor", () => {
    const handleOpenLink = vi.fn();
    editorControllerRegistry.unregister("search-test-pane");
    view.destroy();

    view = mountActiveEditor("check [[MyTargetNote]] here");
    const fakeController = {
      getView: () => view,
      handleOpenLink,
    } as unknown as Parameters<typeof editorControllerRegistry.register>[1];
    editorControllerRegistry.register("search-test-pane", fakeController);

    view.focus();
    view.dispatch({ selection: { anchor: 10, head: 10 } });
    commandService.execute("editor:follow-link");
    expect(handleOpenLink).toHaveBeenCalledWith("MyTargetNote", {
      mode: "current",
    });
  });

  it("editor:open-link-in-new-split triggers handleOpenLink in split mode", () => {
    const handleOpenLink = vi.fn();
    editorControllerRegistry.unregister("search-test-pane");
    view.destroy();

    view = mountActiveEditor("check [[MyTargetNote]] here");
    const fakeController = {
      getView: () => view,
      handleOpenLink,
    } as unknown as Parameters<typeof editorControllerRegistry.register>[1];
    editorControllerRegistry.register("search-test-pane", fakeController);
    view.focus();
    view.dispatch({ selection: { anchor: 10, head: 10 } });
    commandService.execute("editor:open-link-in-new-split");
    expect(handleOpenLink).toHaveBeenCalledWith("MyTargetNote", {
      mode: "split",
    });
  });

  it("keybinding manifest: Alt+Enter → follow-link, CmdOrCtrl+Alt+Enter → split", () => {
    const follow = keybindingService.bindingForCommand("editor:follow-link");
    expect(follow?.key).toBe("Alt+Enter");
    expect(follow?.when).toBe("editorFocused");

    const split = keybindingService.bindingForCommand(
      "editor:open-link-in-new-split",
    );
    expect(split?.key).toBe("CmdOrCtrl+Alt+Enter");
    expect(split?.when).toBe("editorFocused");
  });
});

describe("editor context menu", () => {
  let view: EditorView;

  beforeEach(() => {
    view = mountActiveEditor("some selected text");
  });

  afterEach(() => {
    editorControllerRegistry.unregister("search-test-pane");
    view.destroy();
    document.body.innerHTML = "";
    (document.activeElement as HTMLElement | null)?.blur?.();
    useTabsStore.setState({
      tabs: {},
      root: undefined,
      activePaneId: undefined,
    });
  });

  const shape = (nodes: MenuItemNode[]): string[] =>
    nodes.map((node) =>
      node.type === "separator"
        ? "|"
        : node.type === "submenu"
          ? `${node.title}>${shape(node.children).join(",")}`
          : `${node.label}${node.checked ? " ✓" : ""}`,
    );

  const menuFor = (from: number, to: number): MenuItemNode[] => {
    view.dispatch({ selection: { anchor: from, head: to } });
    // jsdom has no text layout; the caret position is all this probe needs.
    view.posAtCoords = () => null as unknown as number;
    return buildContextMenuTree(
      commandService.getAllCommands(),
      commandService.getContextSubmenus(),
      extractContextMenuState(view, 0, 0),
    );
  };

  it("renders Obsidian's sections, submenus and check state", () => {
    expect(shape(menuFor(0, 4))).toEqual([
      "Add link",
      "Add external link",
      "|",
      'Search for "some"',
      "Format>Bold,Italic,Strikethrough,Highlight>Default,Red,Orange,Yellow,Green,Blue,Purple,|,Code,Math,Comment,|,Clear formatting",
      "Paragraph>Bullet list,Numbered list,Task list,Heading 1,Heading 2,Heading 3,Heading 4,Heading 5,Heading 6,Body ✓,|,Quote",
      "Insert>Footnote,Table,Callout,Horizontal rule,|,Code block,Math block",
      "|",
      "Cut",
      "Copy",
      "Paste",
      "Paste as plain text",
      "Select all",
    ]);
  });

  it("greys clipboard rows out instead of hiding them", () => {
    const tree = menuFor(4, 4);
    const row = (id: string) => {
      const node = tree.find(
        (item) => item.type === "command" && item.command.id === id,
      );
      expect(node).toBeDefined();
      return node;
    };
    expect(row("editor:cut")).toMatchObject({ disabled: true });
    expect(row("editor:copy")).toMatchObject({ disabled: true });
    expect(row("editor:paste")).not.toMatchObject({ disabled: true });
  });
});

describe("editor fold and line commands", () => {
  let view: EditorView;

  beforeEach(() => {
    view = mountActiveEditor("# Top\nintro\n## Child\nbody");
  });

  afterEach(() => {
    editorControllerRegistry.unregister("search-test-pane");
    view.destroy();
    document.body.innerHTML = "";
    (document.activeElement as HTMLElement | null)?.blur?.();
    useTabsStore.setState({
      tabs: {},
      root: undefined,
      activePaneId: undefined,
    });
  });

  const folds = () => foldedRanges(view.state).size;

  const setDoc = (doc: string, anchor = 0) => {
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: doc },
      selection: { anchor },
    });
  };

  it("editor:toggle-fold folds and unfolds the section at the cursor", () => {
    expect(folds()).toBe(0);
    expect(commandService.execute("editor:toggle-fold")).toBe(true);
    expect(folds()).toBe(1);
    expect(commandService.execute("editor:toggle-fold")).toBe(true);
    expect(folds()).toBe(0);
  });

  it("editor:fold-more folds one outline level deeper per execution", () => {
    expect(commandService.execute("editor:fold-more")).toBe(true);
    expect(folds()).toBe(1);
    expect(commandService.execute("editor:fold-more")).toBe(true);
    expect(folds()).toBe(2);
  });

  it("editor:fold-less unfolds one outline level per execution", () => {
    commandService.execute("editor:fold-more");
    commandService.execute("editor:fold-more");
    expect(folds()).toBe(2);

    expect(commandService.execute("editor:fold-less")).toBe(true);
    expect(folds()).toBe(1);
    expect(commandService.execute("editor:fold-less")).toBe(true);
    expect(folds()).toBe(0);
  });

  it("editor:move-line-up moves the cursor line above its neighbour", () => {
    setDoc("first\nsecond\nthird", 6);
    expect(commandService.execute("editor:move-line-up")).toBe(true);
    expect(view.state.doc.toString()).toBe("second\nfirst\nthird");
  });

  it("editor:move-line-down moves the cursor line below its neighbour", () => {
    setDoc("first\nsecond\nthird", 6);
    expect(commandService.execute("editor:move-line-down")).toBe(true);
    expect(view.state.doc.toString()).toBe("first\nthird\nsecond");
  });

  it("editor:join-lines merges the cursor line with the next", () => {
    setDoc("alpha\nbeta\ngamma", 0);
    expect(commandService.execute("editor:join-lines")).toBe(true);
    expect(view.state.doc.toString()).toBe("alpha beta\ngamma");
  });

  it("editor:join-lines leaves the last line unchanged", () => {
    setDoc("alpha\nbeta", 6);
    expect(commandService.execute("editor:join-lines")).toBe(false);
    expect(view.state.doc.toString()).toBe("alpha\nbeta");
  });

  it("hides fold and line commands from the palette without an active editor", () => {
    editorControllerRegistry.unregister("search-test-pane");
    const ids = commandService.getCommands().map((command) => command.id);
    for (const id of [
      "editor:toggle-fold",
      "editor:fold-more",
      "editor:fold-less",
      "editor:move-line-up",
      "editor:move-line-down",
      "editor:join-lines",
    ]) {
      expect(ids).not.toContain(id);
    }
  });
});
