import { describe, it, expect, vi, beforeEach } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { editorControllerRegistry, useActiveNoteStore } from "../../features/editor";
import { flushWorkspaceSaveNow } from "../workspacePersistence";
import { switchVaultOrchestrated, useVaultSwitchStore } from "./vaultSwitch";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}));

vi.mock("../workspacePersistence", () => ({
  flushWorkspaceSaveNow: vi.fn(),
}));

describe("switchVaultOrchestrated", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useVaultSwitchStore.setState({ isSwitching: false, targetVaultPath: null, statusMessage: "" });
    useActiveNoteStore.setState({
      activeNote: { path: "old/note.md", name: "old-note" },
      activeNoteBacklinks: [],
      docStats: null,
      selectionStats: null,
    });
  });

  it("executes pre-drain flush, resets active note, and invokes set_vault in order", async () => {
    const callOrder: string[] = [];

    vi.spyOn(editorControllerRegistry, "flushAllDirty").mockImplementation(async () => {
      callOrder.push("flushAllDirty");
    });

    vi.mocked(flushWorkspaceSaveNow).mockImplementation(async () => {
      callOrder.push("flushWorkspaceSaveNow");
    });

    vi.mocked(invoke).mockImplementation(async (cmd) => {
      if (cmd === "set_vault") {
        callOrder.push("set_vault");
        expect(useActiveNoteStore.getState().activeNote).toBeNull();
        expect(useVaultSwitchStore.getState().isSwitching).toBe(true);
        expect(useVaultSwitchStore.getState().targetVaultPath).toBe("/new/vault");
      }
      return {} as never;
    });

    const invalidateFn = vi.fn().mockImplementation(async () => {
      callOrder.push("invalidateFn");
    });

    const ok = await switchVaultOrchestrated("/new/vault", invalidateFn);

    expect(ok).toBe(true);
    expect(callOrder).toEqual([
      "flushAllDirty",
      "flushWorkspaceSaveNow",
      "set_vault",
      "invalidateFn",
    ]);
    expect(useVaultSwitchStore.getState().isSwitching).toBe(false);
  });

  it("handles set_vault failure gracefully and resets isSwitching", async () => {
    vi.spyOn(editorControllerRegistry, "flushAllDirty").mockResolvedValue();
    vi.mocked(flushWorkspaceSaveNow).mockResolvedValue();
    vi.mocked(invoke).mockRejectedValueOnce(new Error("directory not found"));

    const invalidateFn = vi.fn();
    const ok = await switchVaultOrchestrated("/bad/vault", invalidateFn);

    expect(ok).toBe(false);
    expect(invalidateFn).not.toHaveBeenCalled();
    expect(useVaultSwitchStore.getState().isSwitching).toBe(false);
  });
});
