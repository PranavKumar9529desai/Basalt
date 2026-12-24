import { basename } from "@workspace/utils";
import { describe, expect, it } from "vitest";
import type { AssetInfo } from "../types";
import { filterAssets } from "./filterAssets";

function sampleAsset(
  path: string,
  fileType: AssetInfo["file_type"] = "image",
): AssetInfo {
  return {
    path,
    file_name: basename(path) || path,
    file_type: fileType,
    mime_type: "image/png",
    size_bytes: 1024,
    content_hash: "hash",
    width: null,
    height: null,
    embeds_by: [],
    linked_by: [],
  };
}

const assets: AssetInfo[] = [
  sampleAsset("_attachments/a.png", "image"),
  sampleAsset("_attachments/clip.mp3", "audio"),
  sampleAsset("_attachments/report.pdf", "document"),
];

describe("filterAssets", () => {
  it("passes everything through with defaults", () => {
    const out = filterAssets(assets, "all", "");
    expect(out).toHaveLength(3);
  });

  it("filters by type", () => {
    const out = filterAssets(assets, "audio", "");
    expect(out.map((a) => a.file_name)).toEqual(["clip.mp3"]);
  });

  it("filters by filename search", () => {
    const out = filterAssets(assets, "all", "clip");
    expect(out.map((a) => a.file_name)).toEqual(["clip.mp3"]);
  });
});
