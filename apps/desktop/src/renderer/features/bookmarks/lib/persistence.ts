import { invoke } from "@workspace/platform";
import type { BookmarkItem } from "../types";

let idCounter = 0;
function generateId(prefix: string): string {
  idCounter += 1;
  return `${prefix}-${Date.now()}-${idCounter}`;
}

function ensureIds(rawItems: unknown[]): BookmarkItem[] {
  if (!Array.isArray(rawItems)) return [];
  return rawItems
    .filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null)
    .map((item) => {
      const type = (item.type as string) || "file";
      const id = typeof item.id === "string" ? item.id : generateId(type);
      const ctime = typeof item.ctime === "number" ? item.ctime : Date.now();
      const title = typeof item.title === "string" ? item.title : undefined;

      if (type === "group") {
        const nested = Array.isArray(item.items) ? ensureIds(item.items) : [];
        return {
          id,
          type: "group",
          title: title || "New Group",
          ctime,
          items: nested,
        } as BookmarkItem;
      }

      if (type === "search") {
        return {
          id,
          type: "search",
          query: (item.query as string) || "",
          ctime,
          title,
        } as BookmarkItem;
      }

      if (type === "folder") {
        return {
          id,
          type: "folder",
          path: (item.path as string) || "",
          ctime,
          title,
        } as BookmarkItem;
      }

      if (type === "heading") {
        return {
          id,
          type: "heading",
          path: (item.path as string) || "",
          subpath: (item.subpath as string) || "",
          ctime,
          title,
        } as BookmarkItem;
      }

      return {
        id,
        type: "file",
        path: (item.path as string) || "",
        ctime,
        title,
      } as BookmarkItem;
    });
}

function stripRuntimeIds(items: BookmarkItem[]): unknown[] {
  return items.map((item) => {
    if (item.type === "group") {
      return {
        type: "group",
        ctime: item.ctime,
        title: item.title,
        items: stripRuntimeIds(item.items),
      };
    }
    if (item.type === "search") {
      const res: Record<string, unknown> = {
        type: "search",
        ctime: item.ctime,
        query: item.query,
      };
      if (item.title) res.title = item.title;
      return res;
    }
    if (item.type === "folder") {
      const res: Record<string, unknown> = {
        type: "folder",
        ctime: item.ctime,
        path: item.path,
      };
      if (item.title) res.title = item.title;
      return res;
    }
    if (item.type === "heading") {
      const res: Record<string, unknown> = {
        type: "heading",
        ctime: item.ctime,
        path: item.path,
        subpath: item.subpath,
      };
      if (item.title) res.title = item.title;
      return res;
    }
    const res: Record<string, unknown> = {
      type: "file",
      ctime: item.ctime,
      path: item.path,
    };
    if (item.title) res.title = item.title;
    return res;
  });
}

export async function loadBookmarksFromBackend(): Promise<BookmarkItem[]> {
  try {
    const raw: unknown = await invoke("load_bookmarks");
    return ensureIds(
      typeof raw === "object" &&
        raw !== null &&
        "items" in raw &&
        Array.isArray(raw.items)
        ? raw.items
        : [],
    );
  } catch (err) {
    console.error("[bookmarks] failed to load bookmarks:", err);
    return [];
  }
}

export async function saveBookmarksToBackend(items: BookmarkItem[]): Promise<void> {
  try {
    const data = { items: stripRuntimeIds(items) };
    await invoke("save_bookmarks", { data });
  } catch (err) {
    console.error("[bookmarks] failed to save bookmarks:", err);
  }
}
