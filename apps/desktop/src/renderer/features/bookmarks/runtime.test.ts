import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { BookmarkItem } from "./types";
import * as persistence from "./lib/persistence";
import {
  activateBookmarksRuntime,
  bookmarksRuntimeDescriptor,
} from "./runtime";
import { getBookmarksSnapshot } from "./lib/bookmarkService";

vi.mock("./lib/persistence", () => ({
  loadBookmarksFromBackend: vi.fn(),
  saveBookmarksToBackend: vi.fn(),
}));

const file = (id: string, path: string, title?: string): BookmarkItem => ({
  id,
  type: "file",
  path,
  title,
  ctime: 1,
});

describe("bookmarks runtime activation", () => {
  beforeEach(() => {
    vi.mocked(persistence.loadBookmarksFromBackend).mockReset();
    vi.mocked(persistence.saveBookmarksToBackend).mockReset();
    vi.mocked(persistence.loadBookmarksFromBackend).mockResolvedValue([]);
    vi.mocked(persistence.saveBookmarksToBackend).mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("exposes matching metadata and attaches a real bookmark service", async () => {
    expect(bookmarksRuntimeDescriptor.id).toBe("bookmarks");
    expect(bookmarksRuntimeDescriptor.name).toBe("bookmarks");
    expect(bookmarksRuntimeDescriptor.activate).toBe(activateBookmarksRuntime);

    const runtime = activateBookmarksRuntime({
      getVaultPath: () => "/vault-a",
      getTransport: () => ({}) as never,
    });
    expect(runtime.id).toBe("bookmarks");
    expect(runtime.name).toBe("bookmarks");
    expect(runtime.controller).toBe(runtime.service);

    const items = [file("f1", "notes/a.md", "A")];
    vi.mocked(persistence.loadBookmarksFromBackend).mockResolvedValue(items);
    const seen: BookmarkItem[][] = [];
    runtime.controller.subscribe((next) => seen.push(next));

    await runtime.service.load();
    expect(runtime.controller.getSnapshot()).toEqual(items);
    expect(getBookmarksSnapshot()).toEqual(items);
    expect(seen).toContainEqual(items);

    runtime.reset();
    expect(runtime.controller.getSnapshot()).toEqual([]);
    runtime.dispose();
    runtime.dispose();
    expect(runtime.controller.getSnapshot()).toEqual([]);
    expect(getBookmarksSnapshot()).toEqual([]);
  });

  it("persists mutations through the attached active service", async () => {
    const runtime = activateBookmarksRuntime({
      getVaultPath: () => "/vault-a",
      getTransport: () => ({}) as never,
    });
    const saved = vi.mocked(persistence.saveBookmarksToBackend);
    await runtime.controller.createGroup("Work");
    expect(saved).toHaveBeenCalledTimes(1);
    expect(saved.mock.calls[0]?.[0]?.[0]).toMatchObject({
      type: "group",
      title: "Work",
    });
    runtime.dispose();
  });
});
