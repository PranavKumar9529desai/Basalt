import { describe, expect, it, vi } from "vitest";

import type { FileResult } from "../types";
import { canCreateSwitcher, searchFiles } from "./searchApi";

const { mockSuggestFiles } = vi.hoisted(() => ({
  mockSuggestFiles: vi.fn(),
}));

vi.mock("@workspace/platform", () => ({
  expectSuccess: (value: unknown) => value,
  queries: {},
  suggestFiles: mockSuggestFiles,
}));

function result(path: string): FileResult {
  return { path, title: path, score: 0, indices: [] };
}

describe("canCreateSwitcher", () => {
  it("offers create when only a same-stem .base file exists", () => {
    expect(canCreateSwitcher("Projects", [result("Projects.base")])).toBe(true);
  });

  it("offers create when only a same-stem .pdf file exists", () => {
    expect(canCreateSwitcher("Projects", [result("Projects.pdf")])).toBe(true);
  });

  it("hides create when a same-stem .md note exists", () => {
    expect(canCreateSwitcher("Projects", [result("Projects.md")])).toBe(false);
    expect(canCreateSwitcher("projects", [result("nested/Projects.md")])).toBe(
      false,
    );
  });

  it("hides create when a same-stem .markdown note exists", () => {
    expect(canCreateSwitcher("Projects", [result("Projects.markdown")])).toBe(
      false,
    );
  });

  it("hides create when the query names the markdown file in full", () => {
    expect(canCreateSwitcher("Projects.md", [result("Projects.md")])).toBe(
      false,
    );
  });

  it("offers create for an empty result set and hides it for an empty query", () => {
    expect(canCreateSwitcher("Projects", [])).toBe(true);
    expect(canCreateSwitcher("  ", [])).toBe(false);
  });
});

describe("searchFiles", () => {
  it("propagates leafKind from the suggester for renamed marker-notes", async () => {
    mockSuggestFiles.mockResolvedValue([
      {
        path: "board.md",
        name: "board.md",
        title: "board",
        folder: "",
        backlinks: 0,
        ambiguous: false,
        kind: "note",
        leafKind: "kanban",
        score: 10,
        indices: [],
        indicesBasis: "title",
      },
      {
        path: "Projects.base",
        name: "Projects.base",
        title: "Projects.base",
        folder: "",
        backlinks: 0,
        ambiguous: false,
        kind: "asset",
        score: 9,
        indices: [],
        indicesBasis: "title",
      },
    ]);
    const results = await searchFiles("board", 20);
    expect(results[0]).toMatchObject({ path: "board.md", leafKind: "kanban" });
    expect(results[1].leafKind ?? null).toBeNull();
    expect(mockSuggestFiles).toHaveBeenCalledWith({
      query: "board",
      mode: "open",
      limit: 20,
    });
  });
});
