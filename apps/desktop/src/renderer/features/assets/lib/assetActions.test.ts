import {
  installViewServices,
  WorkingCopyRegistry,
  type ViewServices,
} from "@workspace/views";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runAssetCleanup, runAssetReorganize } from "./assetActions";

const workingCopyRegistry = new WorkingCopyRegistry();

const { cleanupAssetsMock, reorganizeAssetsMock } = vi.hoisted(() => ({
  cleanupAssetsMock: vi.fn(),
  reorganizeAssetsMock: vi.fn(),
}));

vi.mock("./assetIPC", () => ({
  cleanupAssets: cleanupAssetsMock,
  reorganizeAssets: reorganizeAssetsMock,
}));

describe("runAssetCleanup", () => {
  beforeEach(() => {
    workingCopyRegistry.clear();
    installViewServices({ workingCopies: workingCopyRegistry } as unknown as ViewServices);
    vi.restoreAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    cleanupAssetsMock.mockReset().mockResolvedValue({
      orphans_deleted: 1,
      duplicates_deleted: 0,
    });
  });

  afterEach(() => {
    workingCopyRegistry.clear();
    vi.restoreAllMocks();
  });

  it("flushes dirty working copies before invoking cleanupAssets, then reloads", async () => {
    const order: string[] = [];
    let dirty = true;
    workingCopyRegistry.register({
      id: "tab-1",
      path: "notes/draft.md",
      isDirty: () => dirty,
      flush: async () => {
        order.push("flush");
        dirty = false;
      },
    });
    cleanupAssetsMock.mockImplementation(async () => {
      order.push("cleanupAssets");
      return { orphans_deleted: 1, duplicates_deleted: 0 };
    });

    await runAssetCleanup(() => order.push("reloaded"));

    expect(order).toEqual(["flush", "cleanupAssets", "reloaded"]);
    expect(dirty).toBe(false);
  });

  it("fails closed and does not invoke cleanupAssets when a dirty copy fails to flush", async () => {
    workingCopyRegistry.register({
      id: "tab-err",
      path: "boards/flow.canvas",
      isDirty: () => true,
      flush: async () => {
        throw new Error("disk full");
      },
    });

    const reloaded: string[] = [];
    await runAssetCleanup(() => reloaded.push("reloaded"));

    expect(reloaded).toEqual([]);
    expect(cleanupAssetsMock).not.toHaveBeenCalled();
  });

  it("fails closed when a working copy remains dirty after flush", async () => {
    workingCopyRegistry.register({
      id: "tab-still-dirty",
      path: "views/items.base",
      isDirty: () => true,
      flush: async () => {},
    });

    const reloaded: string[] = [];
    await runAssetCleanup(() => reloaded.push("reloaded"));

    expect(reloaded).toEqual([]);
    expect(cleanupAssetsMock).not.toHaveBeenCalled();
  });

  it("fails closed when flushAllDirty rejects", async () => {
    vi.spyOn(workingCopyRegistry, "flushAllDirty").mockRejectedValue(
      new Error("registry failure"),
    );

    const reloaded: string[] = [];
    await runAssetCleanup(() => reloaded.push("reloaded"));

    expect(reloaded).toEqual([]);
    expect(cleanupAssetsMock).not.toHaveBeenCalled();
  });
});

describe("runAssetReorganize", () => {
  beforeEach(() => {
    reorganizeAssetsMock.mockReset().mockResolvedValue({
      files_moved: 2,
      embeds_rewritten: 1,
    });
  });

  it("reorganizes, then reloads through the callback", async () => {
    const order: string[] = [];
    reorganizeAssetsMock.mockImplementation(async () => {
      order.push("reorganized");
      return { files_moved: 2, embeds_rewritten: 1 };
    });
    await runAssetReorganize(() => order.push("reloaded"));
    expect(order).toEqual(["reorganized", "reloaded"]);
  });
});
