import { describe, it, expect, vi, beforeEach } from "vitest";
import { invoke } from "@workspace/platform";
import { editorControllerRegistry, useActiveNoteStore } from "../../features/editor";
import { flushWorkspaceSaveNow } from "../hooks/workspacePersistence";
import { switchVaultOrchestrated, useVaultSwitchStore } from "./vaultSwitch";
import { workingCopyRegistry } from "@workspace/views";

vi.mock("@workspace/platform", () => ({
  invoke: vi.fn(),
}));

vi.mock("../hooks/workspacePersistence", () => ({
  flushWorkspaceSaveNow: vi.fn(),
}));

describe("switchVaultOrchestrated", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useVaultSwitchStore.setState({
      isSwitching: false,
      targetVaultPath: null,
      statusMessage: "",
    });
    useActiveNoteStore.setState({
      activeNote: { path: "old/note.md", name: "old-note" },
      activeNoteBacklinks: [],
      docStats: null,
      selectionStats: null,
    });
  });

  it("drains, swaps the session, hydrates, then clears the old active note", async () => {
    const callOrder: string[] = [];

    vi.spyOn(editorControllerRegistry, "flushAllDirty").mockImplementation(async () => {
      callOrder.push("flushAllDirty");
    });
    vi.spyOn(workingCopyRegistry, "flushAllDirty").mockImplementation(async () => {
      callOrder.push("flushWorkingCopies");
    });
    vi.mocked(flushWorkspaceSaveNow).mockImplementation(async () => {
      callOrder.push("flushWorkspaceSaveNow");
    });
    vi.mocked(invoke).mockImplementation(async (cmd) => {
      if (cmd === "set_vault") {
        callOrder.push("set_vault");
        expect(useVaultSwitchStore.getState().isSwitching).toBe(true);
        expect(useVaultSwitchStore.getState().targetVaultPath).toBe("/new/vault");
        // Still the old note while the session is being swapped: it is only
        // cleared once the swap succeeded, so a failed switch keeps it.
        expect(useActiveNoteStore.getState().activeNote).not.toBeNull();
      }
      return {} as never;
    });

    const ok = await switchVaultOrchestrated("/new/vault", async () => {
      callOrder.push("invalidate");
    });

    expect(ok).toBe(true);
    expect(callOrder).toContain("flushAllDirty");
    expect(callOrder).toContain("flushWorkingCopies");
    expect(callOrder.indexOf("flushAllDirty")).toBeLessThan(
      callOrder.indexOf("flushWorkspaceSaveNow"),
    );
    expect(callOrder.indexOf("flushWorkingCopies")).toBeLessThan(
      callOrder.indexOf("flushWorkspaceSaveNow"),
    );
    expect(callOrder).toContain("set_vault");
    expect(callOrder).toContain("invalidate");
    expect(useActiveNoteStore.getState().activeNote).toBeNull();
    expect(useVaultSwitchStore.getState().isSwitching).toBe(false);
  });

  it("keeps the active note and reports failure when set_vault rejects", async () => {
    vi.spyOn(editorControllerRegistry, "flushAllDirty").mockResolvedValue();
    vi.mocked(flushWorkspaceSaveNow).mockResolvedValue();
    vi.mocked(invoke).mockRejectedValue(new Error("directory not found"));

    const invalidate = vi.fn();
    const ok = await switchVaultOrchestrated("/bad/vault", invalidate);

    expect(ok).toBe(false);
    expect(invalidate).not.toHaveBeenCalled();
    expect(useActiveNoteStore.getState().activeNote?.path).toBe("old/note.md");
    expect(useVaultSwitchStore.getState().isSwitching).toBe(false);
  });

  it("never swaps the session when the pre-drain flush fails", async () => {
    vi.spyOn(editorControllerRegistry, "flushAllDirty").mockRejectedValue(
      new Error("disk full"),
    );

    const ok = await switchVaultOrchestrated("/new/vault", vi.fn());

    expect(ok).toBe(false);
    expect(vi.mocked(invoke)).not.toHaveBeenCalled();
    expect(useVaultSwitchStore.getState().isSwitching).toBe(false);
  });

  it("ignores a second switch while one is in flight", async () => {
    vi.spyOn(editorControllerRegistry, "flushAllDirty").mockResolvedValue();
    vi.spyOn(workingCopyRegistry, "flushAllDirty").mockResolvedValue();
    vi.mocked(flushWorkspaceSaveNow).mockResolvedValue();
    const gate = Promise.withResolvers<unknown>();
    vi.mocked(invoke).mockImplementation(() => gate.promise as never);

    const first = switchVaultOrchestrated("/a", async () => {});
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    const second = await switchVaultOrchestrated("/b", async () => {});
    expect(second).toBe(false);
    // Only the first switch ever reached the backend.
    expect(vi.mocked(invoke)).toHaveBeenCalledTimes(1);

    gate.resolve({});
    expect(await first).toBe(true);
    expect(useVaultSwitchStore.getState().isSwitching).toBe(false);
  });
});
