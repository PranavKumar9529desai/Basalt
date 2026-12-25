import { describe, expect, it, vi } from "vitest";
import type { AssetInfo } from "./types";
import { activateAssetsRuntime, assetsRuntimeDescriptor } from "./runtime";

function asset(path: string, fileType: AssetInfo["file_type"]): AssetInfo {
  return {
    path,
    file_name: path.split("/").pop() ?? path,
    file_type: fileType,
    mime_type: "application/octet-stream",
    size_bytes: 2048,
    content_hash: "hash",
    width: null,
    height: null,
    embeds_by: [],
    linked_by: [],
  };
}

const ASSETS = [
  asset("_attachments/a.png", "image"),
  asset("_attachments/clip.mp3", "audio"),
  asset("_attachments/report.pdf", "document"),
];

describe("assets runtime activation", () => {
  it("exposes descriptor metadata and filters assets", () => {
    expect(assetsRuntimeDescriptor).toMatchObject({ id: "assets", name: "assets" });
    expect(assetsRuntimeDescriptor.activate).toBe(activateAssetsRuntime);
    const runtime = activateAssetsRuntime({ assets: ASSETS });
    expect(runtime.id).toBe("assets");
    expect(runtime.getSnapshot()).toEqual({
      filter: "all",
      search: "",
      loading: false,
      totalCount: 3,
      filteredCount: 3,
    });

    runtime.setFilter("audio");
    expect(runtime.filteredAssets().map((entry) => entry.file_name)).toEqual([
      "clip.mp3",
    ]);
    runtime.setFilter("all");
    runtime.setSearch("clip");
    expect(runtime.filteredAssets().map((entry) => entry.file_name)).toEqual([
      "clip.mp3",
    ]);
    expect(runtime.getSnapshot()).toMatchObject({
      search: "clip",
      filteredCount: 1,
    });
    runtime.reset();
    expect(runtime.getSnapshot()).toMatchObject({
      filter: "all",
      search: "",
      totalCount: 0,
      filteredCount: 0,
    });
    runtime.dispose();
  });

  it("projects picker candidates and delegates pure filter helpers", () => {
    const runtime = activateAssetsRuntime({ assets: ASSETS });
    const candidates = runtime.pickerCandidates();
    expect(candidates).toHaveLength(3);
    expect(candidates[0]).toMatchObject({
      id: "_attachments/a.png",
      title: "a.png",
      subtitle: "_attachments/a.png",
      badge: "image",
      stacked: true,
    });
    expect(runtime.controller.pickerCandidates()[1]?.badge).toBe("audio");
    runtime.setAssets([asset("_attachments/raw.bin", "other")]);
    expect(runtime.pickerCandidates()[0]?.badge).toBeUndefined();
    runtime.dispose();
  });

  it("fetches assets through the injected port and fences pending/reset calls", async () => {
    let resolveFetch: ((assets: AssetInfo[]) => void) | undefined;
    const fetchAssets = vi.fn(
      () =>
        new Promise<AssetInfo[]>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    const runtime = activateAssetsRuntime({
      fetchAssetsPort: { fetchAssets },
    });
    const pending = runtime.fetchAssets();
    expect(fetchAssets).toHaveBeenCalledTimes(1);
    expect(runtime.controller.isLoading()).toBe(true);
    resolveFetch?.(ASSETS);
    await expect(pending).resolves.toEqual(ASSETS);
    expect(runtime.getSnapshot()).toMatchObject({
      loading: false,
      totalCount: 3,
      filteredCount: 3,
    });

    runtime.reset();
    runtime.dispose();
    await expect(runtime.fetchAssets()).resolves.toBeUndefined();
    expect(fetchAssets).toHaveBeenCalledTimes(1);
    runtime.setAssets(ASSETS);
    expect(runtime.getSnapshot().totalCount).toBe(0);
  });
});
