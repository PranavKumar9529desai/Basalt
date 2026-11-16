import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppEventBridge } from "./AppEventBridge";
import type { BatchedFileChangeEvent } from "./types";
import { vaultRevisionHub } from "../vault-state";

let capturedListeners: Record<string, (payload: unknown) => void> = {};
vi.mock("@workspace/platform", () => ({
  listen: vi.fn((event: string, handler: (payload: unknown) => void) => {
    capturedListeners[event] = handler;
    return Promise.resolve(() => {});
  }),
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

  it("advances the vault family revision on a data-changed batch", async () => {
    await bridge.init("/my-vault");
    vaultRevisionHub.reset();
    const before = vaultRevisionHub.revision("tags");

    capturedListeners["vault://data-changed"]({
      generation: 1,
      revision: 1,
      families: ["tags"],
      paths: ["notes/a.md"],
    });

    expect(vaultRevisionHub.revision("tags")).toBe(before + 1);
    expect(vaultRevisionHub.revision("assets")).toBe(before);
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
});
