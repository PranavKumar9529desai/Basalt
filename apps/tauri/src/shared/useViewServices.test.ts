import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
  convertFileSrc: vi.fn((path: string) => `asset://localhost/${encodeURIComponent(path)}`),
}));

import { convertFileSrc } from "@tauri-apps/api/core";
import type { FlatTreeNode } from "../features/vault";
import {
  stemMatch,
  resolveEmbedTarget,
  getAssetUrl,
  assetUrlCache,
} from "./useViewServices";

describe("asset resolution & embed matching", () => {
  const treeNodes: FlatTreeNode[] = [
    {
      path: "_attachments/photo.png",
      name: "photo.png",
      kind: "file",
      depth: 1,
      childCount: 0,
    },
    {
      path: "_attachments/diagram.svg",
      name: "diagram.svg",
      kind: "file",
      depth: 1,
      childCount: 0,
    },
    {
      path: "folder/duplicate.png",
      name: "duplicate.png",
      kind: "file",
      depth: 1,
      childCount: 0,
    },
    {
      path: "other/duplicate.jpg",
      name: "duplicate.jpg",
      kind: "file",
      depth: 1,
      childCount: 0,
    },
  ];

  beforeEach(() => {
    assetUrlCache.clear();
    vi.mocked(convertFileSrc).mockClear();
  });

  describe("stemMatch", () => {
    it("matches exact filename with extension across directories", () => {
      const match = stemMatch(treeNodes, "photo.png");
      expect(match?.path).toBe("_attachments/photo.png");
    });

    it("matches filename stem without extension", () => {
      const match = stemMatch(treeNodes, "diagram");
      expect(match?.path).toBe("_attachments/diagram.svg");
    });

    it("returns null on ambiguous stem matches", () => {
      const match = stemMatch(treeNodes, "duplicate");
      expect(match).toBeNull();
    });

    it("returns null when node is not found", () => {
      const match = stemMatch(treeNodes, "nonexistent.png");
      expect(match).toBeNull();
    });
  });

  describe("resolveEmbedTarget", () => {
    it("resolves wikilink filename to vault-relative path via tree nodes", () => {
      expect(resolveEmbedTarget("photo.png", treeNodes)).toBe("_attachments/photo.png");
    });

    it("normalizes Windows backslashes", () => {
      expect(resolveEmbedTarget("_attachments\\photo.png", treeNodes)).toBe(
        "_attachments/photo.png",
      );
    });

    it("rejects traversal paths", () => {
      expect(resolveEmbedTarget("../secret.png", treeNodes)).toBeNull();
      expect(resolveEmbedTarget("sub/../../secret.png", treeNodes)).toBeNull();
    });

    it("rejects absolute paths", () => {
      expect(resolveEmbedTarget("/etc/shadow", treeNodes)).toBeNull();
      expect(resolveEmbedTarget("C:/Windows/System32/cmd.exe", treeNodes)).toBeNull();
    });

    it("falls back to path if no match in tree", () => {
      expect(resolveEmbedTarget("unindexed/file.png", treeNodes)).toBe(
        "unindexed/file.png",
      );
    });
  });

  describe("getAssetUrl and caching", () => {
    it("calls convertFileSrc and caches result for identical paths", () => {
      const url1 = getAssetUrl("/vault/_attachments/photo.png");
      const url2 = getAssetUrl("/vault/_attachments/photo.png");
      expect(url1).toBe(url2);
      expect(convertFileSrc).toHaveBeenCalledTimes(1);
    });
  });
});
