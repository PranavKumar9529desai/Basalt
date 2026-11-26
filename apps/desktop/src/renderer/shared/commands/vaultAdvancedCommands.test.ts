import { commandService } from "@workspace/commands";
import { clipboard, invoke } from "@workspace/platform";
import { viewRegistry } from "@workspace/views";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { findLeaf, useTabsStore } from "../../features/tabs";
import { useVaultTreeStore, type FlatTreeNode } from "../../features/vault";
import { appEventBridge } from "../events";
import { registerVaultAdvancedCommands } from "./vaultAdvancedCommands";

vi.mock("@workspace/platform", () => ({
  invoke: vi.fn(),
  coreBulk: vi.fn().mockResolvedValue([]),
  clipboard: { writeText: vi.fn() },
}));

const ACTIVE_NOTE = "projects/Alpha.md";
const DUPLICATE_PATH = "projects/Alpha 1.md";
const SOURCE_BODY = "# Alpha\n\nbody";
const NOTE_PATHS = [ACTIVE_NOTE, "projects/Beta.md", "archive/Old.md"];

function note(path: string): FlatTreeNode {
  const parts = path.split("/");
  return {
    name: parts[parts.length - 1] ?? path,
    path,
    kind: "file",
    depth: parts.length - 1,
    childCount: 0,
    leafKind: "markdown",
  };
}

function openActiveNote(path = ACTIVE_NOTE): string {
  return useTabsStore.getState().openTab({
    path,
    title: path,
    viewType: "markdown",
  });
}

function activePath(): string | undefined {
  const state = useTabsStore.getState();
  const leaf = findLeaf(state.root, state.activePaneId);
  const id = leaf?.tabGroup.activeTabId;
  return id ? state.tabs[id]?.path : undefined;
}

const activeNoteCommands = [
  "file:duplicate",
  "file:reveal-in-system",
  "file:open-in-default-app",
  "file:copy-basalt-uri",
];

describe("vault advanced commands", () => {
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
    useVaultTreeStore.getState().setTreeNodes(NOTE_PATHS.map(note));
    vi.mocked(invoke).mockImplementation(async (cmd: string) => {
      if (cmd === "classify_entry") {
        return { document: "markdown", content: "text" };
      }
      if (cmd === "read_file") {
        return SOURCE_BODY;
      }
      return undefined;
    });
    registerVaultAdvancedCommands();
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

  it("hides the random-note command until the vault has notes", () => {
    useVaultTreeStore.getState().setTreeNodes([]);
    expect(commandService.isAvailable("file:open-random-note")).toBe(false);
    useVaultTreeStore.getState().setTreeNodes(NOTE_PATHS.map(note));
    expect(commandService.isAvailable("file:open-random-note")).toBe(true);
  });

  it("file:duplicate copies the active note through the canonical write path and opens the copy", async () => {
    openActiveNote();

    expect(commandService.execute("file:duplicate")).toBe(true);
    await vi.waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("read_file", { path: ACTIVE_NOTE }),
    );
    expect(invoke).toHaveBeenCalledWith("save_note", {
      path: DUPLICATE_PATH,
      content: SOURCE_BODY,
    });
    await vi.waitFor(() => expect(activePath()).toBe(DUPLICATE_PATH));
  });

  it("file:reveal-in-system reveals the active note in the OS file manager", async () => {
    openActiveNote();

    expect(commandService.execute("file:reveal-in-system")).toBe(true);
    await vi.waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("host_reveal_in_folder", {
        path: "/vault/projects/Alpha.md",
      }),
    );
  });

  it("file:open-in-default-app opens the active note with the OS default app", async () => {
    openActiveNote();

    expect(commandService.execute("file:open-in-default-app")).toBe(true);
    await vi.waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("host_open_path", {
        path: "/vault/projects/Alpha.md",
      }),
    );
  });

  it("file:open-random-note opens a note from the vault", async () => {
    expect(commandService.execute("file:open-random-note")).toBe(true);
    await vi.waitFor(() => expect(NOTE_PATHS).toContain(activePath()));
  });

  it("file:copy-basalt-uri copies the canonical Basalt URI of the active note", async () => {
    openActiveNote();

    expect(commandService.execute("file:copy-basalt-uri")).toBe(true);
    await vi.waitFor(() =>
      expect(clipboard.writeText).toHaveBeenCalledWith(
        "basalt://note/projects/Alpha.md",
      ),
    );
  });
});
