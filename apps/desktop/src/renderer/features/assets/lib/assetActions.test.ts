import { installViewServices, type ViewServices } from "@workspace/views";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runAssetCleanup, runAssetReorganize } from "./assetActions";


const { cleanupAssetsMock, reorganizeAssetsMock } = vi.hoisted(() => ({
  cleanupAssetsMock: vi.fn(),
  reorganizeAssetsMock: vi.fn(),
}));

vi.mock("./assetIPC", () => ({
  cleanupAssets: cleanupAssetsMock,
  reorganizeAssets: reorganizeAssetsMock,
}));

describe("runAssetCleanup", () => {
  let flushAll: ReturnType<typeof vi.fn<() => Promise<string[]>>>;

  beforeEach(() => {
    flushAll = vi.fn(async () => []);
    installViewServices({
      documentAuthority: { flushAll },
    } as unknown as ViewServices);
    vi.restoreAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    cleanupAssetsMock.mockReset().mockResolvedValue({
      orphans_deleted: 1,
      duplicates_deleted: 0,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("flushes documents before invoking cleanupAssets, then reloads", async () => {
    const order: string[] = [];
    flushAll.mockImplementation(async () => {
      order.push("flush");
      return [];
    });
    cleanupAssetsMock.mockImplementation(async () => {
      order.push("cleanupAssets");
      return { orphans_deleted: 1, duplicates_deleted: 0 };
    });

    await runAssetCleanup(() => order.push("reloaded"));

    expect(order).toEqual(["flush", "cleanupAssets", "reloaded"]);
  });

  it("fails closed and does not invoke cleanupAssets when the flush rejects", async () => {
    flushAll.mockRejectedValue(new Error("disk full"));

    const reloaded: string[] = [];
    await runAssetCleanup(() => reloaded.push("reloaded"));

    expect(reloaded).toEqual([]);
    expect(cleanupAssetsMock).not.toHaveBeenCalled();
  });

  it("fails closed when a document remains dirty after flush", async () => {
    flushAll.mockResolvedValue(["views/items.base"]);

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
