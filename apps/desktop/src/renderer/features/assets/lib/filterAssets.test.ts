import { basename } from "@workspace/utils";
import { describe, expect, it } from "vitest";
import type { AssetInfo } from "../types";
import { filterAssets } from "./filterAssets";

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
