import {
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  hydrateWorkspaceSnapshot,
  readWorkspaceSnapshotPayload,
} from "./hydrate";
import type { WorkspaceSnapshotV5 } from "./schema";
import {
  saveWorkspaceSnapshot,
  type WorkspaceSaveTransport,
} from "./snapshotPayload";

const VAULT = "/home/me/vault";
const dirs: string[] = [];

function freshDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "basalt-workspace-roundtrip-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function sourceSnapshot(): WorkspaceSnapshotV5 {
  return {
    version: 5,
    main: {
      id: "pane-main",
      type: "tabs",
      currentTab: 1,
      dimension: 100,
      children: [
        {
          id: "leaf-a",
          type: "leaf",
          pinned: true,
          state: { type: "markdown", state: { path: "notes/a.md" } },
        },
        {
          id: "leaf-b",
          type: "leaf",
          state: { type: "markdown", state: { path: "notes/b.md" } },
        },
      ],
    },
    left: {
      id: "sidedock-left",
      type: "split",
      direction: "vertical",
      collapsed: false,
      width: 310,
      children: [
        {
          id: "left-pane",
          type: "tabs",
          currentTab: 0,
          children: [
            {
              id: "explorer",
              type: "leaf",
              state: { type: "file-explorer", state: {} },
            },
          ],
        },
      ],
    },
    right: {
      id: "sidedock-right",
      type: "split",
      direction: "vertical",
      collapsed: true,
      width: 260,
      children: [],
    },
    active: "leaf-b",
  };
}

function diskWorkspaceTransport(
  file: string,
  calls: Array<{ endpoint: string; args?: Record<string, unknown> }>,
): WorkspaceSaveTransport {
  return {
    async send(endpoint, args) {
      calls.push({ endpoint, args });
      if (endpoint !== "save_workspace_state") {
        return { ok: false, error: { message: `unexpected endpoint ${endpoint}` } };
      }
      const snapshot = args?.snapshot;
      const fileViewStates = args?.file_view_states ?? [];
      writeFileSync(
        file,
        JSON.stringify({ snapshot, file_view_states: fileViewStates }, null, 2),
      );
      return { ok: true, value: null };
    },
  };
}

describe("workspace v5 non-mocked disk round trip", () => {
  it("serializes to disk and hydrates back preserving openFolders and recentFiles", async () => {
    const dir = freshDir();
    const file = join(dir, "workspace-snapshot.json");
    const calls: Array<{ endpoint: string; args?: Record<string, unknown> }> = [];
    const transport = diskWorkspaceTransport(file, calls);
    const snapshot = sourceSnapshot();
    const openFolders = ["notes", "notes/deep"];
    const recentFiles = ["notes/a.md", "notes/b.md", "notes/archive/c.md"];

    await saveWorkspaceSnapshot({
      transport,
      workspace: {
        getAllLeaves: () => [
          { id: "leaf-a", state: { path: "notes/a.md" } },
          { id: "leaf-b", state: { path: "notes/b.md" } },
        ],
      },
      snapshot,
      immediate: true,
      state: {
        pinnedCommands: ["app:open-settings"],
        commandRecents: ["workspace:quick-switcher"],
        openFolders: new Set(openFolders),
        recentFiles,
        recentTemplates: ["meeting.md"],
      },
      viewStates: {
        harvestAll: () => ({}),
      },
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]!.endpoint).toBe("save_workspace_state");

    // Read the real bytes back from disk, as the Rust WorkspaceDb would.
    const stored = JSON.parse(readFileSync(file, "utf8")) as {
      snapshot: {
        version: number;
        tabs: { version: number; root: WorkspaceSnapshotV5 };
        pinnedCommands: string[];
        commandRecents: string[];
        recentTemplates: string[];
        file_view_states?: unknown;
      };
      file_view_states: unknown[];
    };
    const saved = stored.snapshot;
    expect(saved.version).toBe(1);
    expect(saved.tabs.version).toBe(5);
    expect(saved.tabs.root.openFolders).toEqual(openFolders);
    expect(saved.tabs.root.recentFiles).toEqual(recentFiles);
    expect(saved.pinnedCommands).toEqual(["app:open-settings"]);
    expect(saved.commandRecents).toEqual(["workspace:quick-switcher"]);
    expect(saved.recentTemplates).toEqual(["meeting.md"]);
    // Legacy outer duplicates and stale inner vaultTree stay absent.
    expect("recentFiles" in saved).toBe(false);
    expect("treeExpandedFolders" in saved).toBe(false);
    expect("vaultTree" in saved.tabs.root).toBe(false);
    expect(stored.file_view_states).toEqual([]);

    const rawPayload = readWorkspaceSnapshotPayload(saved);
    expect(rawPayload).toEqual(saved.tabs.root);

    const hydrated = hydrateWorkspaceSnapshot(saved, { vaultPath: VAULT });
    expect(hydrated.source).toBe("v5");
    expect(hydrated.reasons).toEqual([]);
    expect(hydrated.snapshot.openFolders).toEqual(openFolders);
    expect(hydrated.snapshot.recentFiles).toEqual(recentFiles);
    expect(hydrated.snapshot).toEqual({
      ...snapshot,
      openFolders,
      recentFiles,
    });
  });
});
