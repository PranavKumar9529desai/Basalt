import { describe, expect, it } from "vitest";
import type { BaseRow } from "../types";
import {
  PreviewLruCache,
  extractRowMtime,
  previewCacheKey,
  truncateMarkdownPreview,
} from "./previewCache";

describe("previewCacheKey & extractRowMtime", () => {
  it("builds distinct cache keys for different mtimes on the same path", () => {
    expect(previewCacheKey("notes/a.md", "2026-01-01T00:00:00Z")).not.toBe(
      previewCacheKey("notes/a.md", "2026-01-02T00:00:00Z"),
    );
  });

  it("extracts mtime from file.mtime cell and combines local revision", () => {
    const row: BaseRow = {
      path: "notes/a.md",
      cells: {
        "file.mtime": { type: "datetime", value: "2026-05-01T12:00:00Z" },
      },
      group: null,
    };
    expect(extractRowMtime(row, 0)).toBe("2026-05-01T12:00:00Z:0");
    expect(extractRowMtime(row, 2)).toBe("2026-05-01T12:00:00Z:2");
  });

  it("falls back to local revision when file.mtime cell is omitted", () => {
    const row: BaseRow = {
      path: "notes/a.md",
      cells: { "file.name": { type: "text", value: "a" } },
      group: null,
    };
    expect(extractRowMtime(row, 3)).toBe("rev:3");
  });
});

describe("truncateMarkdownPreview", () => {
  it("strips leading YAML frontmatter and truncates to the configured line limit", () => {
    const bodyLines = Array.from({ length: 60 }, (_, idx) => `Line ${idx + 1}`);
    const raw = `---\ntitle: Alpha\ntags: [a, b]\n---\n\n${bodyLines.join("\n")}`;

    const res = truncateMarkdownPreview(raw, 35);
    expect(res.isEmpty).toBe(false);
    expect(res.slice).not.toContain("title: Alpha");
    const lines = res.slice.split("\n");
    expect(lines.length).toBe(35);
    expect(lines[0]).toBe("Line 1");
    expect(lines[34]).toBe("Line 35");
  });

  it("marks whitespace-only or frontmatter-only notes as empty", () => {
    expect(truncateMarkdownPreview("")).toEqual({ isEmpty: true, slice: "" });
    expect(truncateMarkdownPreview("   \n\t\n")).toEqual({ isEmpty: true, slice: "" });
    expect(truncateMarkdownPreview("---\ntitle: Draft\n---\n   \n")).toEqual({
      isEmpty: true,
      slice: "",
    });
  });

  it("caps long single-line content to maxChars", () => {
    const raw = "x".repeat(5000);
    const res = truncateMarkdownPreview(raw, 36, 120);
    expect(res.isEmpty).toBe(false);
    expect(res.slice.length).toBe(120);
  });
});

describe("PreviewLruCache", () => {
  it("evicts least-recently-used entries when capacity is exceeded and promotes hits", () => {
    const cache = new PreviewLruCache<string>(2);
    cache.set(previewCacheKey("a.md", 1), "A");
    cache.set(previewCacheKey("b.md", 1), "B");

    // Touch a.md so b.md becomes LRU.
    expect(cache.get(previewCacheKey("a.md", 1))).toBe("A");

    cache.set(previewCacheKey("c.md", 1), "C");
    expect(cache.get(previewCacheKey("b.md", 1))).toBeUndefined();
    expect(cache.get(previewCacheKey("a.md", 1))).toBe("A");
    expect(cache.get(previewCacheKey("c.md", 1))).toBe("C");
  });

  it("invalidates all entries for a path", () => {
    const cache = new PreviewLruCache<string>(4);
    cache.set(previewCacheKey("a.md", 1), "A1");
    cache.set(previewCacheKey("a.md", 2), "A2");
    cache.set(previewCacheKey("b.md", 1), "B1");

    cache.invalidatePath("a.md");
    expect(cache.get(previewCacheKey("a.md", 1))).toBeUndefined();
    expect(cache.get(previewCacheKey("a.md", 2))).toBeUndefined();
    expect(cache.get(previewCacheKey("b.md", 1))).toBe("B1");
  });
});
