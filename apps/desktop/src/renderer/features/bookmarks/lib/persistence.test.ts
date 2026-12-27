import { describe, expect, it } from "vitest";
import type { DirectTransport } from "@workspace/platform";
import {
  loadBookmarksFromBackend,
  saveBookmarksToBackend,
} from "./persistence";
import type { BookmarkItem } from "../types";

function fakeTransport(initial: { items?: unknown[] } | null = null) {
  let stored: { items?: unknown[] } | null = initial;
  const transport = {
    async send(endpoint: string, payload?: { data?: { items?: unknown[] } }) {
      if (endpoint === "load_bookmarks") {
        return { ok: true, value: stored };
      }
      if (endpoint === "save_bookmarks") {
        stored = payload?.data ?? { items: [] };
        return { ok: true, value: null };
      }
      throw new Error(`Unexpected endpoint: ${endpoint}`);
    },
  };
  return {
    transport: transport as unknown as DirectTransport,
    getStored: () => stored,
  };
}

describe("bookmarks persistence", () => {
  it("preserves item and group ids across save/load round-trips", async () => {
    const { transport, getStored } = fakeTransport();
    const items: BookmarkItem[] = [
      {
        id: "group-stable-1",
        type: "group",
        title: "Work",
        ctime: 10,
        items: [
          {
            id: "file-stable-1",
            type: "file",
            path: "notes/a.md",
            ctime: 11,
          },
          {
            id: "heading-stable-1",
            type: "heading",
            path: "notes/a.md",
            subpath: "#Plan",
            ctime: 12,
          },
        ],
      },
      {
        id: "search-stable-1",
        type: "search",
        query: "tag:#todo",
        ctime: 13,
      },
      {
        id: "folder-stable-1",
        type: "folder",
        path: "projects",
        ctime: 14,
      },
    ];

    await saveBookmarksToBackend(items, transport);
    expect(getStored()?.items).toMatchObject([
      {
        id: "group-stable-1",
        type: "group",
        items: [
          { id: "file-stable-1", type: "file" },
          { id: "heading-stable-1", type: "heading" },
        ],
      },
      { id: "search-stable-1", type: "search" },
      { id: "folder-stable-1", type: "folder" },
    ]);

    const loaded = await loadBookmarksFromBackend(transport);
    expect(loaded).toEqual(items);
  });
});
