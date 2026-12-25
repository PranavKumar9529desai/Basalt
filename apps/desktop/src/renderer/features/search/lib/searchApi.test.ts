import { beforeEach, describe, expect, it, vi } from "vitest";

import type { FileResult } from "../types";
import {
  SupersededQueryError,
  canCreateSwitcher,
  openFileForPreview,
  searchContent,
  searchFiles,
} from "./searchApi";

const { mockSend } = vi.hoisted(() => ({
  mockSend: vi.fn(),
}));

const fakeTransport = {
  send: mockSend,
  sendBinary: vi.fn(async () => ({ ok: true, value: new Uint8Array() })),
  sendBytes: vi.fn(async () => ({ ok: true, value: undefined })),
  attachPort: () => {},
  shutdown: () => {},
  advanceGeneration: () => 0,
  adoptGeneration: () => {},
  snapshotGeneration: () => 0,
  pendingCount: 0,
  droppedFrames: 0,
} as unknown as import("@workspace/platform").DirectTransport;

function result(path: string): FileResult {
  return { path, title: path, score: 0, indices: [] };
}

beforeEach(() => {
  mockSend.mockReset();
});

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
    mockSend.mockResolvedValue({
      ok: true,
      value: [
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
      ],
    });
    const results = await searchFiles("board", 20, fakeTransport);
    expect(results[0]).toMatchObject({ path: "board.md", leafKind: "kanban" });
    expect(results[1].leafKind ?? null).toBeNull();
    expect(mockSend).toHaveBeenCalledWith("suggest", {
      query: "board",
      mode: "open",
      limit: 20,
    });
  });

  it("rejects with the superseded sentinel on a superseded outcome", async () => {
    mockSend.mockResolvedValue({
      ok: false,
      error: {
        code: "superseded",
        endpoint: "suggest",
        message: "superseded query",
      },
    });
    await expect(searchFiles("board", 20, fakeTransport)).rejects.toBeInstanceOf(
      SupersededQueryError,
    );
  });
});

describe("searchContent", () => {
  it("forwards options and normalizes an absent leafKind to null", async () => {
    mockSend.mockResolvedValue({
      ok: true,
      value: {
        totalHits: 1,
        files: [
          { path: "a.md", title: "A", score: 1, matches: [] },
        ],
      },
    });
    const result = await searchContent("needle", 20, { wholeWord: true }, fakeTransport);
    expect(result.totalHits).toBe(1);
    expect(result.files[0].leafKind).toBeNull();
    expect(mockSend).toHaveBeenCalledWith("search_content", {
      query: "needle",
      limit: 20,
      options: { wholeWord: true },
      channel: "overlay",
    });
  });

  it("forwards the caller's channel and rejects superseded outcomes as droppable", async () => {
    mockSend.mockResolvedValue({
      ok: true,
      value: { totalHits: 0, files: [] },
    });
    await searchContent("needle", 100, undefined, fakeTransport, "dock");
    expect(mockSend).toHaveBeenCalledWith("search_content", {
      query: "needle",
      limit: 100,
      options: undefined,
      channel: "dock",
    });

    mockSend.mockResolvedValue({
      ok: false,
      error: {
        code: "superseded",
        endpoint: "search_content",
        message: "superseded search_content query",
      },
    });
    await expect(
      searchContent("needle", 100, undefined, fakeTransport, "dock"),
    ).rejects.toBeInstanceOf(SupersededQueryError);

    await expect(
      searchContent("needle", 100, undefined, fakeTransport, "agent"),
    ).rejects.toBeInstanceOf(SupersededQueryError);
    expect(mockSend).toHaveBeenLastCalledWith("search_content", {
      query: "needle",
      limit: 100,
      options: undefined,
      channel: "agent",
    });

    mockSend.mockResolvedValue({
      ok: false,
      error: {
        code: "aborted",
        endpoint: "search_content",
        message: "request aborted",
      },
    });
    await expect(
      searchContent("needle", 100, undefined, fakeTransport, "dock"),
    ).rejects.toBeInstanceOf(SupersededQueryError);
  });

  it("does not map a stale_generation frame fence to superseded", async () => {
    mockSend.mockResolvedValue({
      ok: false,
      error: {
        code: "stale_generation",
        endpoint: "search_content",
        message: "stale generation: expected 2, received 1",
      },
    });
    const err = await searchContent("needle", 20, undefined, fakeTransport).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(SupersededQueryError);
    expect((err as Error).message).toContain("stale_generation");
  });

  it("rejects with a coded error on a failed outcome", async () => {
    mockSend.mockResolvedValue({
      ok: false,
      error: {
        code: "search",
        endpoint: "search_content",
        message: "search index not ready",
      },
    });
    await expect(
      searchContent("needle", 20, undefined, fakeTransport),
    ).rejects.toThrow(
      /search index not ready/,
    );
  });
});

describe("openFileForPreview", () => {
  it("returns the note text from open_note", async () => {
    mockSend.mockResolvedValue({ ok: true, value: "# Note" });
    await expect(openFileForPreview("a.md", fakeTransport)).resolves.toBe("# Note");
    expect(mockSend).toHaveBeenCalledWith("open_note", { path: "a.md" });
  });
});
