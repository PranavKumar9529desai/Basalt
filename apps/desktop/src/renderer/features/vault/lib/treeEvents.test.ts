import { describe, expect, it } from "vitest";
import type { FlatTreeNode } from "../types";
import type { VaultContextMenuApi } from "../hooks/useVaultContextMenu";
import type { VaultSelectionApi } from "../hooks/useVaultSelection";
import type { VaultNoteController } from "./types";
import { createTreeEvents } from "./treeEvents";

const folder: FlatTreeNode = {
  name: "docs",
  path: "docs",
  kind: "folder",
  depth: 0,
  childCount: 1,
};
const note: FlatTreeNode = {
  name: "a.md",
  path: "docs/a.md",
  kind: "file",
  depth: 1,
  childCount: 0,
};

function setup() {
  const state = {
    focused: [] as FlatTreeNode[],
    opened: [] as [FlatTreeNode, string][],
    loaded: [] as string[],
    toggled: [] as string[],
    selects: [] as unknown[],
    selections: [] as Set<string>[],
    focusedIds: [] as string[],
    contextNodes: [] as unknown[],
    rootMenus: 0,
  };
  const editor: VaultNoteController = {
    selected: null,
    loadNote: (noteSelection) => {
      state.loaded.push(noteSelection.path ?? noteSelection.name);
    },
    closeNote: () => {},
  };
  const selection = {
    selectedIds: new Set<string>(),
    handleSelect: (item: unknown, modifiers: unknown, visible: FlatTreeNode[]) => {
      state.selects.push({ item, modifiers, visible });
    },
    setSelection: (ids: Set<string>) => {
      state.selections.push(ids);
    },
    setFocusedId: (id: string | null) => {
      if (id) state.focusedIds.push(id);
    },
  } as unknown as VaultSelectionApi;
  const contextMenu = {
    openForNode: (node: FlatTreeNode, event: unknown, multi: boolean) => {
      state.contextNodes.push({ node, event, multi });
    },
    openForRoot: () => {
      state.rootMenus++;
    },
  } as unknown as VaultContextMenuApi;
  const events = createTreeEvents({
    editor,
    onFileOpen: (node, mode) => {
      state.opened.push([node, mode]);
    },
    selection,
    visibleNodes: [folder, note],
    toggleFolder: (path) => {
      state.toggled.push(path);
    },
    contextMenu,
    setFocusedNode: ((value: FlatTreeNode | null) => {
      if (value) state.focused.push(value);
    }) as never,
  });
  return { events, state, selection };
}

describe("createTreeEvents", () => {
  it("opens a file on click and keeps selection rules intact", () => {
    const { events, state } = setup();
    events.onTreeFileClick(note, {
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      button: 0,
    } as never);
    expect(state.focused).toEqual([note]);
    expect(state.selects).toEqual([
      {
        item: { id: "docs/a.md", name: "a.md", isFolder: false, depth: 1 },
        modifiers: { altKey: false, shiftKey: false },
        visible: [folder, note],
      },
    ]);
    expect(state.opened).toEqual([[note, "current"]]);
  });

  it("toggles a folder and opens middle-click files in a tab", () => {
    const { events, state } = setup();
    events.onTreeFolderToggle(folder, { altKey: true, shiftKey: false } as never);
    expect(state.selects).toEqual([
      {
        item: { id: "docs", name: "docs", isFolder: true, depth: 0 },
        modifiers: { altKey: true, shiftKey: false },
        visible: [folder, note],
      },
    ]);
    expect(state.toggled).toEqual(["docs"]);

    events.onTreeFileAuxClick(note, {
      button: 1,
      preventDefault: () => {},
    } as never);
    expect(state.focused).toEqual([folder, note]);
    expect(state.opened).toEqual([[note, "tab"]]);
  });

  it("opens row and background context menus", () => {
    const { events, state, selection } = setup();
    selection.selectedIds = new Set(["docs/a.md", "docs"]);
    events.onTreeContextMenu(note, {} as never);
    expect(state.focusedIds).toEqual(["docs/a.md"]);
    expect(state.contextNodes).toEqual([
      { node: note, event: {}, multi: true },
    ]);
    events.onTreeBackgroundContextMenu({} as never);
    expect(state.rootMenus).toBe(1);
  });
});
