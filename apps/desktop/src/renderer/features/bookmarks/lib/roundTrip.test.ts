import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { DirectTransport } from "@workspace/platform";
import {
  createBookmarkService,
  type BookmarkService,
} from "./bookmarkService";
import type { BookmarkItem } from "../types";

const dirs: string[] = [];
const services: BookmarkService[] = [];

function freshDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "basalt-bookmarks-roundtrip-"));
  dirs.push(dir);
  return dir;
}

function collectIds(items: readonly BookmarkItem[]): string[] {
  const ids: string[] = [];
  for (const item of items) {
    ids.push(item.id);
    if (item.type === "group") ids.push(...collectIds(item.items));
  }
  return ids;
}

function findItem(
  items: readonly BookmarkItem[],
  id: string,
): BookmarkItem | undefined {
  for (const item of items) {
    if (item.id === id) return item;
    if (item.type === "group") {
      const nested = findItem(item.items, id);
      if (nested) return nested;
    }
  }
  return undefined;
}

/** Real filesystem transport: saves write JSON bytes; loads parse them back. */
function diskBookmarkTransport(file: string): DirectTransport {
  return {
    async send(command: string, args?: Record<string, unknown>) {
      if (command === "save_bookmarks") {
        const data = (args as { data?: unknown } | undefined)?.data ?? null;
        writeFileSync(file, JSON.stringify(data, null, 2));
        return { ok: true, value: null };
      }
      if (command === "load_bookmarks") {
        if (!existsSync(file)) return { ok: true, value: { items: [] } };
        return {
          ok: true,
          value: JSON.parse(readFileSync(file, "utf8")) as unknown,
        };
      }
      return {
        ok: false,
        error: {
          code: "unsupported",
          message: `unexpected bookmark endpoint ${command}`,
        },
      };
    },
  } as unknown as DirectTransport;
}

afterEach(() => {
  for (const service of services.splice(0)) service.dispose();
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("bookmarks non-mocked disk round trip", () => {
  it("preserves item ids across save, reload, rename, reload, delete, reload", async () => {
    const dir = freshDir();
    const file = join(dir, "bookmarks.json");
    const transport = diskBookmarkTransport(file);
    const vaultPath = "/vault/roundtrip";
    let seq = 0;

    const writer = createBookmarkService({
      getVaultPath: () => vaultPath,
      getTransport: () => transport,
      now: () => 1_700_000_000_000,
      nextId: (type) => `${type}-${++seq}`,
    });
    services.push(writer);

    const groupId = await writer.createGroup("Research");
    const nestedGroupId = await writer.createGroup("Papers", groupId);
    await writer.addBookmark(
      { type: "file", path: "notes/a.md", title: "Alpha" },
      nestedGroupId,
    );
    await writer.addBookmark({
      type: "heading",
      path: "notes/a.md",
      subpath: "Intro",
      title: "Intro",
    });
    await writer.addBookmark({
      type: "search",
      query: "tag:#todo",
      title: "Todos",
    });
    await writer.addBookmark({ type: "folder", path: "notes/deep" });

    const created = writer.getSnapshot();
    const createdIds = collectIds(created);
    expect(createdIds).toEqual([
      "group-1",
      "group-2",
      "file-3",
      "heading-4",
      "search-5",
      "folder-6",
    ]);

    const persisted = JSON.parse(readFileSync(file, "utf8")) as {
      items: BookmarkItem[];
    };
    expect(collectIds(persisted.items)).toEqual(createdIds);
    expect(persisted.items[0]).toMatchObject({
      id: "group-1",
      type: "group",
      title: "Research",
    });
    expect(findItem(persisted.items, "file-3")).toMatchObject({
      id: "file-3",
      type: "file",
      path: "notes/a.md",
      title: "Alpha",
    });

    // Reload from disk through a fresh service instance.
    const renamer = createBookmarkService({
      getVaultPath: () => vaultPath,
      getTransport: () => transport,
    });
    services.push(renamer);
    const loaded = await renamer.load();
    expect(collectIds(loaded)).toEqual(createdIds);
    expect(findItem(loaded, "folder-6")).toMatchObject({ type: "folder", path: "notes/deep" });
    expect(findItem(loaded, "search-5")).toMatchObject({ type: "search", query: "tag:#todo", title: "Todos" });

    await renamer.renameBookmark("file-3", "Alpha revised");
    await renamer.renameBookmark("group-2", "Published Papers");

    const renamedOnDisk = JSON.parse(readFileSync(file, "utf8")) as {
      items: BookmarkItem[];
    };
    expect(collectIds(renamedOnDisk.items)).toEqual(createdIds);
    expect(findItem(renamedOnDisk.items, "file-3")).toMatchObject({
      id: "file-3",
      type: "file",
      title: "Alpha revised",
    });
    expect(findItem(renamedOnDisk.items, "group-2")).toMatchObject({
      id: "group-2",
      type: "group",
      title: "Published Papers",
    });

    // A second fresh instance sees the renamed metadata with the same ids.
    const deleter = createBookmarkService({
      getVaultPath: () => vaultPath,
      getTransport: () => transport,
    });
    services.push(deleter);
    const afterRename = await deleter.load();
    expect(collectIds(afterRename)).toEqual(createdIds);
    expect(findItem(afterRename, "file-3")).toMatchObject({
      title: "Alpha revised",
    });
    expect(findItem(afterRename, "group-2")).toMatchObject({
      title: "Published Papers",
    });

    await deleter.removeBookmark("heading-4");
    await deleter.removeBookmark("search-5");
    const remainingIds = createdIds.filter(
      (id) => id !== "heading-4" && id !== "search-5",
    );

    const deletedOnDisk = JSON.parse(readFileSync(file, "utf8")) as {
      items: BookmarkItem[];
    };
    expect(collectIds(deletedOnDisk.items)).toEqual(remainingIds);
    expect(findItem(deletedOnDisk.items, "heading-4")).toBeUndefined();
    expect(findItem(deletedOnDisk.items, "search-5")).toBeUndefined();

    // Final reload: surviving ids remain stable, nested ownership intact.
    const reader = createBookmarkService({
      getVaultPath: () => vaultPath,
      getTransport: () => transport,
    });
    services.push(reader);
    const finalItems = await reader.load();
    expect(collectIds(finalItems)).toEqual(remainingIds);
    expect(findItem(finalItems, "file-3")).toMatchObject({
      id: "file-3",
      type: "file",
      path: "notes/a.md",
      title: "Alpha revised",
    });
    const nestedGroup = findItem(finalItems, "group-2");
    expect(nestedGroup?.type).toBe("group");
    if (nestedGroup?.type === "group") {
      expect(collectIds(nestedGroup.items)).toEqual(["file-3"]);
    }
  });
});
