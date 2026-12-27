import type { DirectTransport } from "@workspace/platform";
import type { BookmarkItem } from "../types";

function generateId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function copyOpaqueFields(
  item: Record<string, unknown>,
  known: readonly string[],
): Record<string, unknown> {
  const extras: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(item)) {
    if (!known.includes(key)) extras[key] = value;
  }
  return extras;
}

function ensureIds(rawItems: unknown[]): BookmarkItem[] {
  if (!Array.isArray(rawItems)) return [];
  return rawItems
    .filter(
      (item): item is Record<string, unknown> =>
        typeof item === "object" && item !== null,
    )
    .map((item) => {
      const type = (item.type as string) || "file";
      const id = typeof item.id === "string" ? item.id : generateId(type);
      const ctime = typeof item.ctime === "number" ? item.ctime : Date.now();
      const title = typeof item.title === "string" ? item.title : undefined;
      const extras = copyOpaqueFields(item, [
        "id",
        "type",
        "ctime",
        "title",
        "items",
        "query",
        "path",
        "subpath",
      ]);

      if (type === "group") {
        const nested = Array.isArray(item.items) ? ensureIds(item.items) : [];
        return {
          ...extras,
          id,
          type: "group",
          title: title || "New Group",
          ctime,
          items: nested,
        } as BookmarkItem;
      }

      if (type === "search") {
        return {
          ...extras,
          id,
          type: "search",
          query: (item.query as string) || "",
          ctime,
          title,
        } as BookmarkItem;
      }

      if (type === "folder") {
        return {
          ...extras,
          id,
          type: "folder",
          path: (item.path as string) || "",
          ctime,
          title,
        } as BookmarkItem;
      }

      if (type === "heading") {
        return {
          ...extras,
          id,
          type: "heading",
          path: (item.path as string) || "",
          subpath: (item.subpath as string) || "",
          ctime,
          title,
        } as BookmarkItem;
      }

      return {
        ...extras,
        id,
        type: "file",
        path: (item.path as string) || "",
        ctime,
        title,
      } as BookmarkItem;
    });
}

function serializeBookmarkItems(items: BookmarkItem[]): unknown[] {
  return items.map((item) => {
    const record = item as unknown as Record<string, unknown>;
    if (item.type === "group") {
      const extras = copyOpaqueFields(record, [
        "id",
        "type",
        "ctime",
        "title",
        "items",
      ]);
      return {
        ...extras,
        id: item.id,
        type: "group",
        ctime: item.ctime,
        title: item.title,
        items: serializeBookmarkItems(item.items),
      };
    }
    if (item.type === "search") {
      const res: Record<string, unknown> = {
        ...copyOpaqueFields(record, ["id", "type", "ctime", "title", "query"]),
        id: item.id,
        type: "search",
        ctime: item.ctime,
        query: item.query,
      };
      if (item.title) res.title = item.title;
      return res;
    }
    if (item.type === "folder") {
      const res: Record<string, unknown> = {
        ...copyOpaqueFields(record, ["id", "type", "ctime", "title", "path"]),
        id: item.id,
        type: "folder",
        ctime: item.ctime,
        path: item.path,
      };
      if (item.title) res.title = item.title;
      return res;
    }
    if (item.type === "heading") {
      const res: Record<string, unknown> = {
        ...copyOpaqueFields(record, [
          "id",
          "type",
          "ctime",
          "title",
          "path",
          "subpath",
        ]),
        id: item.id,
        type: "heading",
        ctime: item.ctime,
        path: item.path,
        subpath: item.subpath,
      };
      if (item.title) res.title = item.title;
      return res;
    }
    const res: Record<string, unknown> = {
      ...copyOpaqueFields(record, ["id", "type", "ctime", "title", "path"]),
      id: item.id,
      type: "file",
      ctime: item.ctime,
      path: item.path,
    };
    if (item.title) res.title = item.title;
    return res;
  });
}

export async function loadBookmarksFromBackend(
  transport: DirectTransport,
): Promise<BookmarkItem[]> {
  const outcome = await transport.send<{ items?: unknown[] } | null>(
    "load_bookmarks",
  );
  if (!outcome.ok) {
    throw new Error(
      `load_bookmarks failed (${outcome.error.code}): ${outcome.error.message}`,
    );
  }
  return ensureIds(outcome.value?.items || []);
}

export async function saveBookmarksToBackend(
  items: BookmarkItem[],
  transport: DirectTransport,
): Promise<void> {
  const data = { items: serializeBookmarkItems(items) };
  const outcome = await transport.send("save_bookmarks", { data });
  if (!outcome.ok) {
    throw new Error(
      `save_bookmarks failed (${outcome.error.code}): ${outcome.error.message}`,
    );
  }
}
