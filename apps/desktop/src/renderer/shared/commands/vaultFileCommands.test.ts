import { declareForTest } from "./testUtils";
import { commandService } from "@workspace/commands";
import { clipboard } from "@workspace/platform";
import { viewRegistry } from "@workspace/views";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { collectLeaves, findLeaf, useTabsStore } from "../../features/tabs";
import { useVaultTreeStore, type FlatTreeNode } from "../../features/vault";
import { appEventBridge } from "../events";
import { vaultFileCommandDeclarations } from "./vaultFileCommands";
import { note, openActiveNote } from "./testUtils";
const { hostCall, mockQueries } = vi.hoisted(() => {
  const hostCall = vi.fn<
    (endpoint: string, args?: unknown) => Promise<unknown>
  >(async () => []);
  return {
    hostCall,
    mockQueries: () =>
      new Proxy(
        {} as Record<string, (...args: unknown[]) => Promise<unknown>>,
        {
          get(_target, endpoint: string) {
            return (...args: unknown[]) =>
              hostCall(endpoint, ...args).then((value) => ({
                ok: true,
                value,
              }));
          },
        },
      ),
  };
});

vi.mock("@workspace/platform", async (importOriginal) => {
  return {
    ...(await importOriginal<typeof import("@workspace/platform")>()),
    bulk: {
      get_vault_tree: vi
        .fn()
        .mockResolvedValue({ ok: true, value: new Uint8Array(0) }),
      get_graph: vi
        .fn()
        .mockResolvedValue({ ok: true, value: new Uint8Array(0) }),
    },
    clipboard: { writeText: vi.fn() },
    queries: mockQueries(),
  };
});

const CREATED_PATH = "projects/Untitled.md";
const ACTIVE_NOTE = "projects/Alpha.md";

function folder(path: string): FlatTreeNode {
  const parts = path.split("/");
  return {
    name: parts[parts.length - 1] ?? path,
    path,
    kind: "folder",
    depth: parts.length - 1,
    childCount: 0,
  };
}

const activeNoteCommands = [
  "file:create-note-in-folder",
  "file:create-note-in-new-tab",
  "file:create-note-in-split",
  "file:move-to-folder",
  "file:reveal-in-tree",
  "file:copy-path",
  "file:copy-relative-path",
];

describe("vault file commands", () => {
  beforeAll(() => {
    viewRegistry.register({
      type: "markdown",
      name: "Markdown",
      component: () => null,
      extensions: [".md"],
      dataMode: "text",
    });
  });

  beforeEach(() => {
    vi.clearAllMocks();
    useTabsStore.getState().reset();
    useVaultTreeStore.getState().reset();
    appEventBridge.setSession("/vault");
    vi.mocked(hostCall).mockImplementation(async (cmd: string) => {
      if (cmd === "create_untitled_note") {
        return { path: CREATED_PATH, name: "Untitled.md" };
      }
      if (cmd === "classify_entry") {
        return { document: "markdown", content: "text" };
      }
      return undefined;
    });
    declareForTest(vaultFileCommandDeclarations());
  });

  afterEach(() => {
    appEventBridge.setSession(null);
  });

  it("hides active-note commands until a note is open", () => {
    for (const id of activeNoteCommands) {
      expect(commandService.isAvailable(id), id).toBe(false);
    }
    openActiveNote();
    for (const id of activeNoteCommands) {
      expect(commandService.isAvailable(id), id).toBe(true);
    }
  });

  it("file:create-folder creates a unique folder in the active note's folder", async () => {
    useVaultTreeStore
      .getState()
      .setTreeNodes([folder("projects"), folder("projects/New folder")]);
    openActiveNote();

    expect(commandService.execute("file:create-folder")).toBe(true);
    await vi.waitFor(() =>
      expect(hostCall).toHaveBeenCalledWith("create_folder", {
        name: "New folder 2",
        parent: "projects",
      }),
    );
  });

  it("file:create-note-in-folder creates beside the active note and navigates the pane", async () => {
    const original = openActiveNote();

    expect(commandService.execute("file:create-note-in-folder")).toBe(true);
    await vi.waitFor(() =>
      expect(hostCall).toHaveBeenCalledWith("create_untitled_note", {
        parent: "projects",
      }),
    );
    await vi.waitFor(() => {
      const state = useTabsStore.getState();
      const leaf = findLeaf(state.root, state.activePaneId);
      const activeId = leaf?.tabGroup.activeTabId;
      expect(activeId).toBe(original);
      expect(activeId ? state.tabs[activeId]?.path : undefined).toBe(
        CREATED_PATH,
      );
    });
  });

  it("file:create-note-in-new-tab leaves the active note open in its tab", async () => {
    const original = openActiveNote();

    expect(commandService.execute("file:create-note-in-new-tab")).toBe(true);
    await vi.waitFor(() => {
      const state = useTabsStore.getState();
      const leaf = findLeaf(state.root, state.activePaneId);
      const activeId = leaf?.tabGroup.activeTabId;
      expect(activeId).not.toBe(original);
      expect(activeId ? state.tabs[activeId]?.path : undefined).toBe(
        CREATED_PATH,
      );
      expect(state.tabs[original]?.path).toBe(ACTIVE_NOTE);
      expect(leaf?.tabGroup.tabIds).toHaveLength(2);
    });
  });

  it("file:create-note-in-split opens the created note in a second pane", async () => {
    openActiveNote();

    expect(commandService.execute("file:create-note-in-split")).toBe(true);
    await vi.waitFor(() => {
      const state = useTabsStore.getState();
      const leaves = collectLeaves(state.root);
      expect(leaves).toHaveLength(2);
      expect(state.activePaneId).toBe(leaves[1]?.id);
      const active = findLeaf(state.root, state.activePaneId);
      const activeId = active?.tabGroup.activeTabId;
      expect(activeId ? state.tabs[activeId]?.path : undefined).toBe(
        CREATED_PATH,
      );
    });
  });

  it("file:move-to-folder offers a folder step and moves the note through canonical IPC", async () => {
    useVaultTreeStore
      .getState()
      .setTreeNodes([folder("projects"), folder("archive"), note(ACTIVE_NOTE)]);
    openActiveNote();

    expect(commandService.execute("file:move-to-folder")).toBe(true);
    const step = commandService.getPaletteStep("file:move-to-folder");
    expect(step).toBeDefined();
    const options = await step!.loadItems();
    expect(options.map((option) => option.id)).toEqual([
      "__vault_root__",
      "archive",
    ]);

    await options[1].onSelect();
    await vi.waitFor(() =>
      expect(hostCall).toHaveBeenCalledWith("move_paths", {
        source_paths: [ACTIVE_NOTE],
        destination_rel_path: "archive",
      }),
    );
  });

  it("file:move-to-folder repoints an open tab to the note's new path", async () => {
    useVaultTreeStore.getState().setTreeNodes([folder("archive")]);
    openActiveNote();

    const step = commandService.getPaletteStep("file:move-to-folder");
    const options = await step!.loadItems();
    await options.find((option) => option.id === "archive")!.onSelect();

    await vi.waitFor(() => {
      const state = useTabsStore.getState();
      const moved = Object.values(state.tabs).find(
        (tab) => tab.path === "archive/Alpha.md",
      );
      expect(moved).toBeDefined();
    });
  });

  it("file:reveal-in-tree expands every ancestor of the active note", () => {
    openActiveNote("projects/deep/Alpha.md");

    expect(commandService.execute("file:reveal-in-tree")).toBe(true);
    const openFolders = useVaultTreeStore.getState().openFolders;
    expect(openFolders.has("projects")).toBe(true);
    expect(openFolders.has("projects/deep")).toBe(true);
  });

  it("copies absolute and vault-relative paths of the active note", async () => {
    openActiveNote();

    expect(commandService.execute("file:copy-path")).toBe(true);
    await vi.waitFor(() =>
      expect(clipboard.writeText).toHaveBeenCalledWith(
        "/vault/projects/Alpha.md",
      ),
    );

    expect(commandService.execute("file:copy-relative-path")).toBe(true);
    await vi.waitFor(() =>
      expect(clipboard.writeText).toHaveBeenCalledWith(ACTIVE_NOTE),
    );
  });
});
