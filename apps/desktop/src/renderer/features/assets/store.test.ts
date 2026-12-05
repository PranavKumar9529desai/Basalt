import { basename } from "@workspace/utils";
import { workingCopyRegistry } from "@workspace/views";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as assetIPC from "./lib/assetIPC";
import {
  filterAssets,
  useAssetsActions,
  useAssetsStore,
  useFilteredAssets,
} from "./store";
import type { AssetInfo } from "./types";

function sampleAsset(
  path: string,
  contentHash: string,
  fileType: AssetInfo["file_type"] = "image",
  embedsBy: string[] = [],
  linkedBy: string[] = [],
): AssetInfo {
  return {
    path,
    file_name: basename(path) || path,
    file_type: fileType,
    mime_type: "image/png",
    size_bytes: 1024,
    content_hash: contentHash,
    width: null,
    height: null,
    embeds_by: embedsBy,
    linked_by: linkedBy,
  };
}

const assets: AssetInfo[] = [
  sampleAsset("_attachments/a.png", "hash-a", "image", ["note.md"]),
  sampleAsset("_attachments/dup1.png", "hash-b", "image", ["note.md"]),
  sampleAsset("_attachments/dup2.png", "hash-b", "image", []),
  sampleAsset("_attachments/clip.mp3", "hash-c", "audio", []),
];

describe("filterAssets", () => {
  it("passes everything through with defaults", () => {
    const out = filterAssets(assets, "all", "", false, false);
    expect(out).toHaveLength(4);
  });

  it("filters by type", () => {
    const out = filterAssets(assets, "audio", "", false, false);
    expect(out.map((a) => a.file_name)).toEqual(["clip.mp3"]);
  });

  it("filters orphans", () => {
    const out = filterAssets(assets, "all", "", false, true);
    expect(out.map((a) => a.file_name)).toEqual(["dup2.png", "clip.mp3"]);
  });

  it("filters duplicates by content hash group", () => {
    const out = filterAssets(assets, "all", "", true, false);
    expect(out.map((a) => a.file_name)).toEqual(["dup1.png", "dup2.png"]);
  });

  it("filters by filename search", () => {
    const out = filterAssets(assets, "all", "clip", false, false);
    expect(out.map((a) => a.file_name)).toEqual(["clip.mp3"]);
  });
});

describe("useFilteredAssets", () => {
  beforeEach(() => {
    useAssetsStore.setState({
      assets,
      filter: "all",
      search: "",
      showDuplicatesOnly: false,
      showOrphansOnly: false,
      auditReport: null,
      loading: false,
    });
  });

  it("returns a stable array reference across re-renders while inputs are unchanged", () => {
    // Regression: the old single-selector version returned a fresh array on
    // every call whenever a filter was active. zustand v5 feeds that straight
    // into useSyncExternalStore as the snapshot, so React saw an unstable
    // snapshot and re-rendered forever ("Maximum update depth exceeded").
    useAssetsStore.setState({ filter: "image" });
    const { result, rerender } = renderHook(() => useFilteredAssets());

    const first = result.current;
    rerender();
    expect(result.current).toBe(first);

    // Store changes that do not affect the filtered view must not churn the
    // reference either.
    useAssetsStore.setState({ loading: true });
    rerender();
    expect(result.current).toBe(first);
  });

  it("reacts to filtering inputs", () => {
    useAssetsStore.setState({ filter: "audio" });
    const { result } = renderHook(() => useFilteredAssets());
    expect(result.current.map((a) => a.file_name)).toEqual(["clip.mp3"]);
  });
});

describe("useAssetsActions.runCleanup", () => {
  beforeEach(() => {
    workingCopyRegistry.clear();
    vi.restoreAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    workingCopyRegistry.clear();
    vi.restoreAllMocks();
  });

  it("flushes dirty working copies before invoking cleanupAssets", async () => {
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

    const cleanupSpy = vi
      .spyOn(assetIPC, "cleanupAssets")
      .mockImplementation(async () => {
        order.push("cleanupAssets");
        return { orphans_deleted: 1, duplicates_deleted: 0 };
      });
    vi.spyOn(assetIPC, "fetchAssets").mockResolvedValue([]);
    vi.spyOn(assetIPC, "fetchAssetAudit").mockResolvedValue({
      orphan_count: 0,
      duplicate_count: 0,
      assets: [],
    });

    const { result } = renderHook(() => useAssetsActions());
    await act(async () => {
      await result.current.runCleanup();
    });

    expect(order).toEqual(["flush", "cleanupAssets"]);
    expect(cleanupSpy).toHaveBeenCalledTimes(1);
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

    const cleanupSpy = vi.spyOn(assetIPC, "cleanupAssets");
    const { result } = renderHook(() => useAssetsActions());
    await act(async () => {
      await result.current.runCleanup();
    });

    expect(cleanupSpy).not.toHaveBeenCalled();
  });

  it("fails closed when a working copy remains dirty after flush", async () => {
    workingCopyRegistry.register({
      id: "tab-still-dirty",
      path: "views/items.base",
      isDirty: () => true,
      flush: async () => {},
    });

    const cleanupSpy = vi.spyOn(assetIPC, "cleanupAssets");
    const { result } = renderHook(() => useAssetsActions());
    await act(async () => {
      await result.current.runCleanup();
    });

    expect(cleanupSpy).not.toHaveBeenCalled();
  });

  it("fails closed when flushAllDirty rejects", async () => {
    vi.spyOn(workingCopyRegistry, "flushAllDirty").mockRejectedValue(
      new Error("registry failure"),
    );

    const cleanupSpy = vi.spyOn(assetIPC, "cleanupAssets");
    const { result } = renderHook(() => useAssetsActions());
    await act(async () => {
      await result.current.runCleanup();
    });

    expect(cleanupSpy).not.toHaveBeenCalled();
  });
});
