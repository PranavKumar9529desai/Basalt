import { describe, expect, it } from "vitest";
import type { FileMatch, LineMatch } from "../types";
import { buildDockSearchRows, countMatchRows } from "./resultRows";

const line = (lineNumber: number, text = `line ${lineNumber}`): LineMatch => ({
  lineNumber,
  text,
  highlights: [],
  contextBefore: [],
  contextAfter: [],
});

const file = (path: string, matches: LineMatch[]): FileMatch => ({
  path,
  title: path.replace(/^.*\//, ""),
  leafKind: null,
  score: 1,
  matches,
});

describe("buildDockSearchRows", () => {
  it("emits one header per file in encounter order, then its matches", () => {
    const sorted = [
      file("notes/b.md", [line(2), line(5)]),
      file("notes/a.md", [line(1)]),
    ];
    const rows = buildDockSearchRows(sorted, () => false);

    expect(rows.map((row) => row.key)).toEqual([
      "file:notes/b.md",
      "match:notes/b.md:2",
      "match:notes/b.md:5",
      "file:notes/a.md",
      "match:notes/a.md:1",
    ]);
    expect(rows.filter((row) => row.kind === "file-header")).toHaveLength(2);
  });

  it("dedupes a repeated path and line to one match row", () => {
    const sorted = [file("notes/a.md", [line(3, "first"), line(3, "second")])];
    const rows = buildDockSearchRows(sorted, () => false);
    expect(rows.filter((row) => row.kind === "match")).toHaveLength(1);
    expect(countMatchRows(sorted)).toBe(1);
  });

  it("gives a property-only hit a synthetic match row", () => {
    const sorted = [file("notes/tagged.md", [])];
    const rows = buildDockSearchRows(sorted, () => false);

    expect(rows).toHaveLength(2);
    const match = rows[1];
    expect(match.kind).toBe("match");
    if (match.kind !== "match") return;
    expect(match.key).toBe("match:notes/tagged.md:0");
    expect(match.propertyOnly).toBe(true);
    expect(match.match.lineNumber).toBe(0);
    expect(countMatchRows(sorted)).toBe(1);
  });

  it("keeps only the header for a collapsed file", () => {
    const sorted = [
      file("notes/a.md", [line(1), line(2)]),
      file("notes/b.md", [line(4)]),
    ];
    const rows = buildDockSearchRows(sorted, (path) => path === "notes/a.md");

    expect(rows).toEqual([
      expect.objectContaining({
        kind: "file-header",
        key: "file:notes/a.md",
        collapsed: true,
      }),
      expect.objectContaining({
        kind: "file-header",
        key: "file:notes/b.md",
        collapsed: false,
      }),
      expect.objectContaining({ kind: "match", key: "match:notes/b.md:4" }),
    ]);
  });
});
