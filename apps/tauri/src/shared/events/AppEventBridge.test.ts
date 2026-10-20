import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppEventBridge } from "./AppEventBridge";
import type { BatchedFileChangeEvent } from "./types";
import { keybindingService } from "@workspace/keybindings";

let capturedListeners: Record<string, (event: { payload: unknown }) => void> = {};
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn((event: string, handler: (event: { payload: unknown }) => void) => {
    capturedListeners[event] = handler;
    return Promise.resolve(() => {});
  }),
}));
vi.mock("@workspace/keybindings", () => ({
  keybindingService: {
    handleAccelerated: vi.fn(),
  },
}));

describe("AppEventBridge", () => {
  let bridge: AppEventBridge;

  beforeEach(() => {
    vi.useFakeTimers();
    bridge = new AppEventBridge();
    bridge.setSession("/my-vault");
  });

  afterEach(() => {
    bridge.destroy();
    vi.restoreAllMocks();
  });

  it("subscribes and receives synchronously emitted events", () => {
    const received: string[] = [];
    const unsubscribe = bridge.subscribe("app:focus", () => {
      received.push("focus");
    });

    bridge.emit("app:focus", undefined);
    expect(received).toEqual(["focus"]);

    unsubscribe();
    bridge.emit("app:focus", undefined);
    expect(received).toEqual(["focus"]);
  });

  it("coalesces created followed by modified into created and normalizes to relative path", () => {
    let batch: BatchedFileChangeEvent | null = null;
    bridge.subscribe("vault:files-changed", (b) => {
      batch = b;
    });

    bridge.queueFileChange({
      path: "/my-vault/notes/a.md",
      kind: "created",
      needsTreeRefresh: true,
    });
    bridge.queueFileChange({
      path: "/my-vault/notes/a.md",
      kind: "modified",
      needsTreeRefresh: false,
    });

    vi.advanceTimersByTime(20);

    expect(batch).not.toBeNull();
    expect(batch!.changes).toEqual([
      {
        path: "notes/a.md",
        kind: "created",
        needsTreeRefresh: true,
      },
    ]);
    expect(batch!.paths.has("notes/a.md")).toBe(true);
    expect(batch!.needsTreeRefresh).toBe(true);
  });

  it("drops files created and deleted within the same micro-batch", () => {
    let batch: BatchedFileChangeEvent | null = null;
    bridge.subscribe("vault:files-changed", (b) => {
      batch = b;
    });

    bridge.queueFileChange({
      path: "/my-vault/notes/temp.md",
      kind: "created",
      needsTreeRefresh: true,
    });
    bridge.queueFileChange({
      path: "/my-vault/notes/temp.md",
      kind: "deleted",
      needsTreeRefresh: true,
    });

    vi.advanceTimersByTime(20);

    expect(batch).toBeNull();
  });

  it("coalesces modified followed by deleted into deleted", () => {
    let batch: BatchedFileChangeEvent | null = null;
    bridge.subscribe("vault:files-changed", (b) => {
      batch = b;
    });

    bridge.queueFileChange({
      path: "/my-vault/notes/old.md",
      kind: "modified",
      needsTreeRefresh: false,
    });
    bridge.queueFileChange({
      path: "/my-vault/notes/old.md",
      kind: "deleted",
      needsTreeRefresh: true,
    });

    vi.advanceTimersByTime(20);

    expect(batch).not.toBeNull();
    expect(batch!.changes).toEqual([
      {
        path: "notes/old.md",
        kind: "deleted",
        needsTreeRefresh: true,
      },
    ]);
  });

  it("drops events from a different vault path when activeVaultPath is set", () => {
    let batch: BatchedFileChangeEvent | null = null;
    bridge.subscribe("vault:files-changed", (b) => {
      batch = b;
    });

    bridge.queueFileChange({
      path: "/other-vault/notes/x.md",
      kind: "modified",
      needsTreeRefresh: false,
    });

    vi.advanceTimersByTime(20);

    expect(batch).toBeNull();
  });

  it("normalizes and isolates Windows paths", () => {
    bridge.setSession("C:/my-vault");

    let batch: BatchedFileChangeEvent | null = null;
    bridge.subscribe("vault:files-changed", (b) => {
      batch = b;
    });

    // Event from another Windows drive/folder
    bridge.queueFileChange({
      path: "C:\\other-vault\\notes\\x.md",
      kind: "modified",
      needsTreeRefresh: false,
    });

    // Event from current Windows vault
    bridge.queueFileChange({
      path: "C:\\my-vault\\notes\\win.md",
      kind: "modified",
      needsTreeRefresh: true,
    });

    vi.advanceTimersByTime(20);

    expect(batch).not.toBeNull();
    expect(batch!.changes).toEqual([
      {
        path: "notes/win.md",
        kind: "modified",
        needsTreeRefresh: true,
      },
    ]);
    expect(batch!.paths.has("notes/win.md")).toBe(true);
  });

  it("clears pending changes when session switches", () => {
    let batch: BatchedFileChangeEvent | null = null;
    bridge.subscribe("vault:files-changed", (b) => {
      batch = b;
    });

    bridge.queueFileChange({
      path: "/my-vault/notes/a.md",
      kind: "modified",
      needsTreeRefresh: false,
    });

    bridge.setSession("/new-vault");
    vi.advanceTimersByTime(20);

    expect(batch).toBeNull();
  });

  it("dispatches app://accelerator to keybindingService.handleAccelerated", async () => {
    await bridge.init("/my-vault");

    const handler = capturedListeners["app://accelerator"];
    expect(handler).toBeDefined();
    handler({ payload: "CmdOrCtrl+Shift+T" });
    expect(keybindingService.handleAccelerated).toHaveBeenCalledWith("CmdOrCtrl+Shift+T");
  });
});
