import { describe, it, expect, vi, beforeEach } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { fileRecoveryService, tickFileRecoverySnapshots } from "./fileRecoveryService";
import { useTabsStore } from "../features/tabs";
import { editorControllerRegistry } from "../features/editor";
import type { EditorController } from "../features/editor";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}));

describe("fileRecoveryService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("invokes save_file_recovery_snapshot with correct arguments", async () => {
    vi.mocked(invoke).mockResolvedValueOnce(1728000000);
    const ts = await fileRecoveryService.saveSnapshot(
      "notes/test.md",
      "# Content",
      "manual",
    );

    expect(invoke).toHaveBeenCalledWith("save_file_recovery_snapshot", {
      path: "notes/test.md",
      content: "# Content",
      reason: "manual",
    });
    expect(ts).toBe(1728000000);
  });

  it("invokes list_file_recovery_snapshots and returns metadata", async () => {
    const meta = [
      {
        path: "notes/test.md",
        timestamp: 1728000000,
        size_bytes: 9,
        reason: "autosave",
      },
    ];
    vi.mocked(invoke).mockResolvedValueOnce(meta);
    const result = await fileRecoveryService.listSnapshots("notes/test.md");

    expect(invoke).toHaveBeenCalledWith("list_file_recovery_snapshots", {
      path: "notes/test.md",
    });
    expect(result).toEqual(meta);
  });

  it("invokes purge_expired_file_recovery_snapshots with maxAgeSecs", async () => {
    vi.mocked(invoke).mockResolvedValueOnce(3);
    const count = await fileRecoveryService.purgeExpired(604800);

    expect(invoke).toHaveBeenCalledWith(
      "purge_expired_file_recovery_snapshots",
      {
        maxAgeSecs: 604800,
      },
    );
    expect(count).toBe(3);
  });

  it("ticks dirty editors and triggers saveSnapshot", async () => {
    const mockTab = {
      id: "tab-1",
      path: "notes/draft.md",
      title: "draft",
      leafType: "markdown",
      viewMode: "edit" as const,
      isPinned: false,
      isPreview: false,
      isDirty: true,
      createdAt: Date.now(),
      lastAccessedAt: Date.now(),
    };
    useTabsStore.setState({
      tabs: {
        "tab-1": mockTab,
      },
    });

    const mockController = {
      getDirtyIds: () => new Set(["tab-1"]),
      getTabPath: (id: string) => (id === "tab-1" ? "notes/draft.md" : null),
      getTabDocText: vi.fn().mockReturnValue("# Unsaved Work"),
    } as unknown as EditorController;

    editorControllerRegistry.register("pane-1", mockController);
    vi.mocked(invoke).mockResolvedValue(12345);

    await tickFileRecoverySnapshots();

    expect(invoke).toHaveBeenCalledWith("save_file_recovery_snapshot", {
      path: "notes/draft.md",
      content: "# Unsaved Work",
      reason: "autosave",
    });

    editorControllerRegistry.unregister("pane-1");
  });
});
