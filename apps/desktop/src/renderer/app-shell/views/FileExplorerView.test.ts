// @vitest-environment jsdom
import {
  EventBus,
  ViewStateRegistry,
  type AppHub,
} from "@workspace/app-api";
import type { EndpointTables } from "@workspace/platform";
import { createAgent } from "@workspace/ui/components/ui/agent";
import { createIconSvg } from "@workspace/icons";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTreeIndexFromNodes } from "../../features/vault/runtime";
import type { FlatTreeNode } from "../../features/vault/types";
import { Workspace } from "../../features/workspace";
import { createWorkspaceEventSink, ViewRegistry } from "../../shared/app";
import { createVaultPresentation } from "../../shared/app/vaultPresentation";
import type { App } from "../../shared/app/App";
import { createFileDragService } from "../../shared/file-dnd/fileDragService";
import { ViewHost } from "../viewHost";
import { createBuiltinViewDescriptors } from "../registrations";
import { createFileExplorerBasaltView } from "./FileExplorerBasaltView";
import { mountFileExplorerView } from "./FileExplorerView";

const workspaceActionMocks = vi.hoisted(() => ({
  openNote: vi.fn(async (_path: string, _options?: unknown) => "opened-leaf"),
}));

vi.mock("../../shared/actions/workspaceActions", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../shared/actions/workspaceActions")>();
  return { ...actual, openNote: workspaceActionMocks.openNote };
});

const encoder = new TextEncoder();

function encodeTreeBytes(
  nodes: Array<{
    path: string;
    isFolder?: boolean;
    leafTag?: number;
    depth?: number;
    mtime?: number;
  }>,
): Uint8Array {
  const parts: number[] = [
    0x42, 0x54, 0x52, 0x45, 4, 0, 0, 0,
    nodes.length & 0xff,
    (nodes.length >> 8) & 0xff,
    (nodes.length >> 16) & 0xff,
    (nodes.length >> 24) & 0xff,
  ];
  for (const node of nodes) {
    const pathBytes = encoder.encode(node.path);
    parts.push((node.isFolder ? 1 : 0) | ((node.leafTag ?? 0) << 1));
    const depth = node.depth ?? 0;
    parts.push(depth & 0xff, (depth >> 8) & 0xff);
    parts.push(0, 0, 0, 0);
    const mtime = node.mtime ?? 0;
    parts.push(
      mtime & 0xff,
      (mtime >> 8) & 0xff,
      (mtime >> 16) & 0xff,
      (mtime >> 24) & 0xff,
    );
    parts.push(0, 0, 0, 0);
    parts.push(pathBytes.length & 0xff, (pathBytes.length >> 8) & 0xff);
    parts.push(...pathBytes);
    parts.push(0);
  }
  return Uint8Array.from(parts);
}

const SAMPLE_NODES: FlatTreeNode[] = [
  { name: "zeta", path: "zeta", kind: "folder", depth: 0, childCount: 2 },
  { name: "b.md", path: "zeta/b.md", kind: "file", depth: 1, childCount: 0, leafKind: "markdown" },
  { name: "a.md", path: "zeta/a.md", kind: "file", depth: 1, childCount: 0, leafKind: "markdown" },
  { name: "alpha.md", path: "alpha.md", kind: "file", depth: 0, childCount: 0, leafKind: "markdown" },
  { name: "board.canvas", path: "board.canvas", kind: "file", depth: 0, childCount: 0, leafKind: "canvas" },
];

const SAMPLE_BYTES = encodeTreeBytes([
  { path: "zeta", isFolder: true, depth: 0 },
  { path: "zeta/b.md", leafTag: 1, depth: 1, mtime: 20 },
  { path: "zeta/a.md", leafTag: 1, depth: 1, mtime: 10 },
  { path: "alpha.md", leafTag: 1, depth: 0, mtime: 30 },
  { path: "board.canvas", leafTag: 2, depth: 0, mtime: 40 },
]);

function makeEndpoints() {
  const calls = {
    create_note: vi.fn(async (args: { name: string; parent: string | null }) => ({
      ok: true as const,
      value: { name: args.name, path: args.parent ? `${args.parent}/${args.name}` : args.name },
    })),
    create_folder: vi.fn(async (args: { name: string; parent: string | null }) => ({
      ok: true as const,
      value: args.parent ? `${args.parent}/${args.name}` : args.name,
    })),
    create_untitled_note: vi.fn(async (args: { parent: string | null }) => ({
      ok: true as const,
      value: { name: "Untitled.md", path: args.parent ? `${args.parent}/Untitled.md` : "Untitled.md" },
    })),
    move_paths: vi.fn(async () => ({ ok: true as const, value: undefined })),
    rename_note: vi.fn(async (args: { path: string; new_name: string }) => ({
      ok: true as const,
      value: { path: `${args.new_name}.md`, name: `${args.new_name}.md`, updated_files: [] },
    })),
    rename_path: vi.fn(async (args: { path: string; new_name: string }) => ({
      ok: true as const,
      value: { path: args.new_name, name: args.new_name, updated_files: [] },
    })),
    host_trash_paths: vi.fn(async () => ({ ok: true as const, value: [] })),
    host_clipboard_write_text: vi.fn(async () => ({ ok: true as const, value: undefined })),
    get_vault_tree: vi.fn(async () => ({ ok: true as const, value: SAMPLE_BYTES })),
  };
  const endpoints = {
    queries: {
      create_note: calls.create_note,
      create_folder: calls.create_folder,
      create_untitled_note: calls.create_untitled_note,
      move_paths: calls.move_paths,
      rename_note: calls.rename_note,
      rename_path: calls.rename_path,
    },
    hostCommands: {
      host_trash_paths: calls.host_trash_paths,
      host_clipboard_write_text: calls.host_clipboard_write_text,
    },
    bulk: {
      get_vault_tree: calls.get_vault_tree,
    },
  } as unknown as EndpointTables;
  return { endpoints, calls };
}

function makeHarness(overrides?: {
  getTreeBytes?: ReturnType<typeof vi.fn>;
  settings?: Record<string, unknown>;
}) {
  const events = new EventBus();
  const views = new ViewRegistry();
  const viewStates = new ViewStateRegistry();
  const workspace = new Workspace({
    views,
    events: createWorkspaceEventSink(events),
  });
  const settingsMap = new Map<string, unknown>(
    Object.entries(overrides?.settings ?? {}),
  );
  const settingsSet = vi.fn(async (key: string, value: unknown) => {
    settingsMap.set(key, value);
    events.emit("settings:changed", { key, value });
  });
  const getTreeBytes = overrides?.getTreeBytes ?? vi.fn(async () => SAMPLE_BYTES);
  const { endpoints, calls } = makeEndpoints();
  const presentation = createVaultPresentation();
  presentation.vaultTree.refresh.configureEndpoints(() => endpoints);
  const app = {
    events,
    views,
    viewStates,
    workspace,
    endpoints,
    presentation,
    vault: {
      vaultPath: "/vault",
      vaultName: "vault",
      getTreeBytes,
    },
    settings: {
      get: (key: string) => settingsMap.get(key),
      set: settingsSet,
      has: (key: string) => settingsMap.has(key),
      getAll: () => Object.fromEntries(settingsMap),
      onChanged: (listener: (p: { key: string; value: unknown }) => void) =>
        events.on("settings:changed", listener),
      applyAll: () => {},
    },
  } as unknown as App & AppHub;
  const host = new ViewHost({
    app,
    workspace,
    shouldManage: (type) => views.isNative(type),
  });
  return {
    events,
    views,
    viewStates,
    workspace,
    host,
    endpoints,
    calls,
    getTreeBytes,
    presentation,
    settingsSet,
    cleanup: () => {
      host.dispose();
      presentation.dispose();
      workspace.dispose();
      views.dispose();
      viewStates.clear();
      events.clear();
    },
  };
}

function rowPaths(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll<HTMLElement>('[role="treeitem"]'))
    .map((el) => {
      const transform = el.parentElement?.style.transform ?? "";
      const match = /translateY\((-?\d+(?:\.\d+)?)px\)/.exec(transform);
      return {
        path: el.getAttribute("data-tree-path") ?? "",
        y: match ? Number(match[1]) : 0,
      };
    })
    .sort((a, b) => a.y - b.y)
    .map((item) => item.path);
}

describe("createFileExplorerBasaltView on ViewHost", () => {
  beforeEach(() => {
    if (typeof Element.prototype.scrollIntoView !== "function") {
      Element.prototype.scrollIntoView = () => {};
    }
    if (typeof Element.prototype.getAnimations !== "function") {
      Element.prototype.getAnimations = () => [];
    }
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.useRealTimers();
  });

  it("wires built-in explorer clicks and created notes to workspace openNote", async () => {
    const h = makeHarness();
    const descriptor = createBuiltinViewDescriptors({
      services: {} as never,
      presentation: h.presentation,
    }).find((candidate) => candidate.type === "file-explorer");
    expect(descriptor).toBeDefined();
    h.views.register({
      ...descriptor!,
      title: descriptor!.name,
    });
    const leaf = h.workspace.getLeaf({
      viewType: "file-explorer",
      state: { openFolders: [] },
      newTab: true,
    });
    document.body.appendChild(leaf.contentEl);
    await h.presentation.vaultTree.refresh.refresh();
    await vi.waitFor(() => {
      expect(rowPaths(leaf.contentEl)).toContain("alpha.md");
    });

    workspaceActionMocks.openNote.mockClear();
    const row = leaf.contentEl.querySelector<HTMLElement>(
      '[data-tree-path="alpha.md"]',
    )!;
    row.click();
    expect(workspaceActionMocks.openNote).toHaveBeenCalledWith("alpha.md", {
      mode: "current",
    });

    workspaceActionMocks.openNote.mockClear();
    const newNoteBtn = leaf.contentEl.querySelector<HTMLButtonElement>(
      'button[aria-label="New note"]',
    )!;
    newNoteBtn.click();
    await vi.waitFor(() => {
      expect(workspaceActionMocks.openNote).toHaveBeenCalledWith("Untitled.md", {
        renameOnOpen: true,
        mode: "tab",
      });
    });

    h.cleanup();
  });

  it("mounts from the vault-owned tree presentation, preserves Rust order, and has one refresh path", async () => {
    const { events, views, workspace, host, getTreeBytes, calls, presentation, cleanup } = makeHarness();
    const refreshSpy = vi.spyOn(presentation.vaultTree.refresh, "refresh");

    views.register({
      type: "file-explorer",
      name: "Files",
      createView: () => createFileExplorerBasaltView({ presentation }),
    });

    const leaf = workspace.getLeaf({
      viewType: "file-explorer",
      state: { openFolders: [] },
      newTab: true,
    });
    document.body.appendChild(leaf.contentEl);

    await presentation.vaultTree.refresh.refresh();
    await vi.waitFor(() => {
      expect(rowPaths(leaf.contentEl)).toEqual([
        "zeta",
        "alpha.md",
        "board.canvas",
      ]);
    });
    expect(refreshSpy).toHaveBeenCalledTimes(1);
    expect(calls.get_vault_tree).toHaveBeenCalledTimes(1);
    expect(getTreeBytes).not.toHaveBeenCalled();
    expect(leaf.contentEl.querySelector('[role="tree"][aria-label="File tree"]')).not.toBeNull();
    expect(leaf.contentEl.querySelector('[data-scroll-host="file-tree"]')).not.toBeNull();

    // Expanding a folder mutates the shared vault tree store.
    const chevron = leaf.contentEl.querySelector<HTMLButtonElement>(
      '[data-tree-path="zeta"] [data-folder-chevron]',
    );
    expect(chevron).not.toBeNull();
    chevron!.click();
    expect(rowPaths(leaf.contentEl)).toEqual([
      "zeta",
      "zeta/b.md",
      "zeta/a.md",
      "alpha.md",
      "board.canvas",
    ]);
    expect(leaf.state.openFolders).toEqual(["zeta"]);
    const view = host.getMountedView(leaf.id)!;
    expect(view.getViewState?.()).toEqual({ openFolders: ["zeta"] });

    // Malformed BTRE bytes keep the previous index intact, with no duplicate
    // explorer-owned decode path.
    calls.get_vault_tree.mockResolvedValueOnce({ ok: true as const, value: new Uint8Array([1, 2, 3]) });
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    await presentation.vaultTree.refresh.refresh();
    expect(calls.get_vault_tree).toHaveBeenCalledTimes(2);
    expect(rowPaths(leaf.contentEl)).toEqual([
      "zeta",
      "zeta/b.md",
      "zeta/a.md",
      "alpha.md",
      "board.canvas",
    ]);
    errSpy.mockRestore();

    // Raw vault events are owned by the runtime tree refresh, not this view:
    // the view adds no second listener/decode path.
    events.emit("vault:revalidated", { generation: 1, revision: 3, previousRevision: 2 });
    await Promise.resolve();
    expect(calls.get_vault_tree).toHaveBeenCalledTimes(2);

    cleanup();
    expect(leaf.contentEl.querySelector("[data-basalt-file-explorer]")).toBeNull();
  });

  it("renders tree leaf icons from registered view descriptors", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const views = new ViewRegistry();
    views.register({
      type: "markdown",
      glyph: "file-text",
      extensions: [".md"],
      dataMode: "text",
    });
    views.register({
      type: "kanban",
      glyph: "kanban",
      extensions: [".kanban.md", ".kanban"],
      dataMode: "text",
    });
    views.register({
      type: "canvas",
      glyph: "layout-dashboard",
      extensions: [".canvas"],
      dataMode: "text",
    });
    views.register({
      type: "base",
      glyph: "table",
      extensions: [".base"],
      dataMode: "text",
    });
    const treeIndex = createTreeIndexFromNodes(
      [
        { name: "board.kanban.md", path: "board.kanban.md", kind: "file", depth: 0, childCount: 0, leafKind: "kanban" },
        { name: "plan.canvas", path: "plan.canvas", kind: "file", depth: 0, childCount: 0, leafKind: "canvas" },
        { name: "Projects.base", path: "Projects.base", kind: "file", depth: 0, childCount: 0 },
      ],
      1,
    );
    const handle = mountFileExplorerView(container, {
      vaultPath: "/vault",
      treeSource: { getTreeIndex: () => treeIndex, subscribe: () => () => {} },
      views,
    });
    await Promise.resolve();

    for (const [path, glyph] of [
      ["board.kanban.md", "kanban"],
      ["plan.canvas", "layout-dashboard"],
      ["Projects.base", "table"],
    ] as const) {
      const row = container.querySelector<HTMLElement>(
        `[data-tree-path="${path}"]`,
      );
      expect(row, path).not.toBeNull();
      expect(row!.querySelector("svg")?.innerHTML, path).toBe(
        createIconSvg(glyph, { size: 14, stroke: 2 })?.innerHTML,
      );
    }
    expect(
      container.querySelector('[data-tree-path="board.kanban.md"]')?.getAttribute("data-leaf-kind"),
    ).toBe("kanban");

    handle.destroy();
  });

  it("supports toolbar controls with agent parity, selection modifiers, keyboard nav, and Ctrl+C copy", async () => {
    const agent = createAgent({ allow: () => true });
    const onOpenNode = vi.fn();
    const writeClipboard = vi.fn(async () => {});
    const onSortOrderChange = vi.fn();
    const onToggleAutoReveal = vi.fn();

    const container = document.createElement("div");
    document.body.appendChild(container);
    const treeIndex = createTreeIndexFromNodes(SAMPLE_NODES, 1);

    const handle = mountFileExplorerView(container, {
      vaultPath: "/vault",
      treeSource: {
        getTreeIndex: () => treeIndex,
        subscribe: () => () => {},
      },
      onOpenNode,
      writeClipboard,
      onSortOrderChange,
      onToggleAutoReveal,
      getActiveNotePath: () => ({ path: "zeta/a.md", name: "a.md" }),
    });
    await Promise.resolve();

    // Agent snapshot discovers toolbar controls.
    const snap = agent.snapshot();
    const expandEntry = snap.find((e) => e.label === "Expand all");
    expect(expandEntry?.component).toBe("button");
    const expandRes = await agent.act({
      steps: [{ ref: expandEntry!.ref, action: "press" }],
    });
    expect(expandRes.ok).toBe(true);
    expect(handle.controller.getOpenFolders().has("zeta")).toBe(true);
    expect(rowPaths(container)).toHaveLength(5);

    // Auto-reveal toggle reveals active note and persists toggle.
    const revealEntry = agent.snapshot().find((e) => e.label === "Auto-reveal active file");
    expect(revealEntry?.component).toBe("toggle");
    const revealRes = await agent.act({
      steps: [{ ref: revealEntry!.ref, action: "setPressed", args: [true] }],
    });
    expect(revealRes.ok).toBe(true);
    expect(onToggleAutoReveal).toHaveBeenCalledWith(true);

    // Selection: plain click, Alt toggle, Shift range, Mod-click leaves selection untouched.
    const rowAlpha = container.querySelector<HTMLElement>('[data-tree-path="alpha.md"]')!;
    const rowZetaA = container.querySelector<HTMLElement>('[data-tree-path="zeta/a.md"]')!;
    const rowBoard = container.querySelector<HTMLElement>('[data-tree-path="board.canvas"]')!;
    rowZetaA.click();
    expect([...handle.controller.getSelectedIds()]).toEqual(["zeta/a.md"]);
    rowBoard.dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true }));
    expect([...handle.controller.getSelectedIds()]).toEqual([
      "zeta/a.md",
      "alpha.md",
      "board.canvas",
    ]);
    rowAlpha.dispatchEvent(new MouseEvent("click", { bubbles: true, altKey: true }));
    expect(handle.controller.getSelectedIds().has("alpha.md")).toBe(false);
    rowAlpha.dispatchEvent(new MouseEvent("click", { bubbles: true, ctrlKey: true }));
    expect(handle.controller.getSelectedIds().has("alpha.md")).toBe(false);
    expect(onOpenNode).toHaveBeenLastCalledWith(
      expect.objectContaining({ path: "alpha.md" }),
      "tab",
    );

    // Middle-click opens in new tab without changing selection.
    rowAlpha.dispatchEvent(new MouseEvent("auxclick", { bubbles: true, button: 1 }));
    expect(onOpenNode).toHaveBeenLastCalledWith(
      expect.objectContaining({ path: "alpha.md" }),
      "tab",
    );

    // Ctrl+C copies selected paths.
    const scroller = container.querySelector<HTMLElement>('[data-scroll-host="file-tree"]')!;
    scroller.dispatchEvent(new KeyboardEvent("keydown", { key: "c", ctrlKey: true, bubbles: true }));
    await Promise.resolve();
    expect(writeClipboard).toHaveBeenCalledWith("zeta/a.md\nboard.canvas");

    // Keyboard nav: ArrowDown / ArrowUp / ArrowLeft to parent / ArrowLeft collapse.
    rowZetaA.focus();
    scroller.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    expect([...handle.controller.getSelectedIds()]).toEqual(["alpha.md"]);
    scroller.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    expect([...handle.controller.getSelectedIds()]).toEqual(["zeta/a.md"]);
    scroller.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    expect([...handle.controller.getSelectedIds()]).toEqual(["zeta"]);
    scroller.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    expect(handle.controller.getOpenFolders().has("zeta")).toBe(false);

    // Sort menu opens and calls onSortOrderChange.
    const sortTrigger = container.querySelector<HTMLElement>(
      'button[aria-label="Change sort order"]',
    );
    sortTrigger!.click();
    await vi.waitFor(() => {
      const item = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find(
        (el) => el.textContent?.includes("Modified time (new to old)"),
      );
      expect(item).toBeDefined();
      item!.click();
    });
    expect(onSortOrderChange).toHaveBeenCalledWith("mtime-desc");

    handle.destroy();
    expect(container.querySelector("[data-basalt-file-explorer]")).toBeNull();
  });

  it("supports inline create/rename, context menu actions, bookmarks, native delete dialog, and pure DOM drag ghost", async () => {
    const { endpoints, calls } = makeEndpoints();
    const onRefreshTree = vi.fn(async () => {});
    const onToggleBookmark = vi.fn();
    const onCloseActiveNote = vi.fn();
    const prefetchMarkdown = vi.fn();
    const fileDrag = createFileDragService({ onDrop: vi.fn() });

    const container = document.createElement("div");
    document.body.appendChild(container);
    const treeIndex = createTreeIndexFromNodes(SAMPLE_NODES, 1);

    const handle = mountFileExplorerView(container, {
      vaultPath: "/vault",
      openFolders: ["zeta"],
      treeSource: {
        getTreeIndex: () => treeIndex,
        subscribe: () => () => {},
      },
      getEndpoints: () => endpoints,
      getActiveNotePath: () => ({ path: "alpha.md", name: "alpha.md" }),
      onRefreshTree,
      onCloseActiveNote,
      isBookmarked: (path) => path === "alpha.md",
      onToggleBookmark,
      fileDrag,
      prefetchMarkdown,
    });

    // Inline create folder via toolbar button.
    const newFolderBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="New folder"]',
    )!;
    newFolderBtn.click();
    const createInput = await vi.waitFor(() => {
      const el = container.querySelector<HTMLInputElement>(
        'input[aria-label="New folder name"]',
      );
      expect(el).not.toBeNull();
      return el!;
    });
    createInput.value = "projects/";
    createInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await vi.waitFor(() => {
      expect(calls.create_folder).toHaveBeenCalledWith({
        name: "projects",
        parent: null,
      });
    });

    // Inline rename via context menu on alpha.md.
    const rowAlpha = container.querySelector<HTMLElement>('[data-tree-path="alpha.md"]')!;
    rowAlpha.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, clientX: 50, clientY: 60 }),
    );
    await vi.waitFor(() => {
      expect(document.querySelector('[data-slot="context-menu-content"]')).not.toBeNull();
    });
    const menuItems = Array.from(
      document.querySelectorAll<HTMLElement>('[data-slot="context-menu-content"] [role="menuitem"]'),
    );
    expect(menuItems.some((el) => el.textContent?.includes("Remove Bookmark"))).toBe(true);
    const bookmarkItem = menuItems.find((el) => el.textContent?.includes("Remove Bookmark"))!;
    bookmarkItem.click();
    expect(onToggleBookmark).toHaveBeenCalledWith("alpha.md", "file");

    // Re-open context menu and trigger Rename.
    rowAlpha.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, clientX: 50, clientY: 60 }),
    );
    const renameItem = await vi.waitFor(() => {
      const el = Array.from(
        document.querySelectorAll<HTMLElement>('[role="menuitem"]'),
      ).find((item) => item.textContent?.trim() === "Rename");
      expect(el).toBeDefined();
      return el!;
    });
    renameItem.click();
    const renameInput = await vi.waitFor(() => {
      const el = container.querySelector<HTMLInputElement>(
        'input[aria-label=\'Rename "alpha"\']',
      );
      expect(el).not.toBeNull();
      return el!;
    });
    renameInput.value = "renamed";
    renameInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await vi.waitFor(() => {
      expect(calls.rename_note).toHaveBeenCalledWith({
        path: "alpha.md",
        new_name: "renamed",
      });
    });

    // Delete via context menu opens native alertdialog and closes active note on confirm.
    rowAlpha.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, clientX: 50, clientY: 60 }),
    );
    const deleteItem = await vi.waitFor(() => {
      const el = Array.from(
        document.querySelectorAll<HTMLElement>('[role="menuitem"]'),
      ).find((item) => item.textContent?.trim() === "Delete");
      expect(el).toBeDefined();
      return el!;
    });
    deleteItem.click();
    const confirmBtn = await vi.waitFor(() => {
      const el = document.querySelector<HTMLButtonElement>(
        '[role="alertdialog"] button[aria-label="Delete"]',
      );
      expect(el).not.toBeNull();
      return el!;
    });
    confirmBtn.click();
    await vi.waitFor(() => {
      expect(calls.host_trash_paths).toHaveBeenCalledWith({
        paths: ["alpha.md"],
      });
      expect(onCloseActiveNote).toHaveBeenCalledTimes(1);
    });

    // Drag start prefetches markdown and renders pure DOM ghost pill.
    rowAlpha.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true, button: 0, clientX: 10, clientY: 10 }),
    );
    expect(prefetchMarkdown).toHaveBeenCalledWith("alpha.md");
    window.dispatchEvent(
      new PointerEvent("pointermove", { bubbles: true, clientX: 80, clientY: 90 }),
    );
    const ghost = document.querySelector("[data-file-drag-ghost]");
    expect(ghost).not.toBeNull();
    expect(ghost?.textContent).toContain("alpha");
    window.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true }));
    expect(document.querySelector("[data-file-drag-ghost]")).toBeNull();

    handle.destroy();
    fileDrag.dispose();
  });
});
