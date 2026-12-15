import {
  createDirectTransport,
  queries,
  type DirectPortLike,
  type DirectTransport,
  type SendOutcome,
} from "@workspace/platform";
import {
  answerDirectRequest,
  type DirectCoreSurface,
} from "@workspace/platform/direct-wire";
import { getViewServices } from "@workspace/views";
import {
  loadBookmarksFromBackend,
  saveBookmarksToBackend,
} from "./persistence";
import type { BookmarkGroupItem, BookmarkInput, BookmarkItem } from "../types";

const queryEndpoints = queries as unknown as Record<
  string,
  | ((args?: Record<string, unknown>) => Promise<SendOutcome<unknown>>)
  | undefined
>;

function mapFailureCode(code: string): string {
  switch (code) {
    case "unknown_endpoint":
    case "bulk_on_host_router":
      return "unknown_command";
    case "request_failed":
      return "internal";
    default:
      return code;
  }
}

const querySurface: DirectCoreSurface = {
  invokeCoded: async (command, args) => {
    const endpoint = queryEndpoints[command];
    if (!endpoint) {
      return {
        ok: false,
        error: { code: "unknown_command", message: command },
      };
    }
    const outcome = await endpoint(args);
    return outcome.ok
      ? { ok: true, value: outcome.value }
      : {
          ok: false,
          error: {
            code: mapFailureCode(outcome.error.code),
            message: outcome.error.message,
          },
        };
  },
  invokeBinary: async () => {
    throw new Error("binary commands unavailable on the query-table port");
  },
  invokeBytesCoded: async () => ({
    ok: false,
    error: {
      code: "unknown_command",
      message: "byte commands unavailable on the query-table port",
    },
  }),
};

/** In-process port answering direct frames from the platform query table. */
class QueryTablePort implements DirectPortLike {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: unknown) => void) | null = null;

  postMessage(data: Uint8Array): void {
    void answerDirectRequest(data, querySurface).then((frame) => {
      this.onmessage?.({ data: frame });
    });
  }

  start(): void {}
}

let defaultTransport: DirectTransport | undefined;

function resolveTransport(): DirectTransport {
  defaultTransport ??= createDirectTransport({ port: new QueryTablePort() });
  return defaultTransport;
}

/** Stable empty snapshot for vault-mismatch reads (`useSyncExternalStore` identity). */
const EMPTY_BOOKMARKS: BookmarkItem[] = [];

let snapshot: BookmarkItem[] = EMPTY_BOOKMARKS;
let snapshotVaultPath: string | null = null;
let epoch = 0;
const listeners = new Set<(items: BookmarkItem[]) => void>();

function currentVaultPath(): string | null {
  return getViewServices()?.vaultPath ?? null;
}

function publish(items: BookmarkItem[]): void {
  snapshot = items;
  snapshotVaultPath = currentVaultPath();
  for (const listener of listeners) listener(items);
}

/** Latest published snapshot, scoped to the installed vault. */
export function getBookmarksSnapshot(): BookmarkItem[] {
  return snapshotVaultPath === currentVaultPath() ? snapshot : EMPTY_BOOKMARKS;
}

export function subscribeBookmarks(
  listener: (items: BookmarkItem[]) => void,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Drops the snapshot and invalidates in-flight pulls and mutations. */
export function resetBookmarks(): void {
  epoch += 1;
  publish(EMPTY_BOOKMARKS);
}

// Pulls and mutations run one at a time so a mutation saves against the
// items the previous operation published, not a stale backend read.
let chain: Promise<unknown> = Promise.resolve();

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = chain.then(task, task);
  chain = run.catch(() => {});
  return run;
}

function isStale(atEpoch: number, vaultPath: string | null): boolean {
  return atEpoch !== epoch || currentVaultPath() !== vaultPath;
}

/** Pulls bookmark items through the platform query and publishes them. */
export function loadBookmarks(): Promise<BookmarkItem[]> {
  const atEpoch = epoch;
  const vaultPath = currentVaultPath();
  return enqueue(async () => {
    try {
      const items = await loadBookmarksFromBackend(resolveTransport());
      if (isStale(atEpoch, vaultPath)) return getBookmarksSnapshot();
      publish(items);
      return items;
    } catch (err) {
      console.error("[bookmarks] failed to load bookmarks:", err);
      return getBookmarksSnapshot();
    }
  });
}

function newItemId(type: string): string {
  return `${type}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function addItemToTree(
  items: BookmarkItem[],
  newItem: BookmarkItem,
  targetGroupId?: string,
): BookmarkItem[] {
  if (!targetGroupId) return [...items, newItem];
  return items.map((item) => {
    if (item.type === "group") {
      if (item.id === targetGroupId) {
        return { ...item, items: [...item.items, newItem] };
      }
      return { ...item, items: addItemToTree(item.items, newItem, targetGroupId) };
    }
    return item;
  });
}

function removeItemFromTree(items: BookmarkItem[], id: string): BookmarkItem[] {
  return items
    .filter((item) => item.id !== id)
    .map((item) =>
      item.type === "group"
        ? { ...item, items: removeItemFromTree(item.items, id) }
        : item,
    );
}

function renameItemInTree(
  items: BookmarkItem[],
  id: string,
  title: string,
): BookmarkItem[] {
  return items.map((item) => {
    if (item.id === id) return { ...item, title };
    if (item.type === "group") {
      return { ...item, items: renameItemInTree(item.items, id, title) };
    }
    return item;
  });
}

function pathMatches(item: BookmarkItem, path: string): boolean {
  return (
    (item.type === "file" || item.type === "folder" || item.type === "heading") &&
    (item.path === path ||
      item.path.endsWith(`/${path}`) ||
      path.endsWith(`/${item.path}`))
  );
}

/** Path check over a supplied item tree. */
export function isPathBookmarkedIn(items: BookmarkItem[], path: string): boolean {
  for (const item of items) {
    if (pathMatches(item, path)) return true;
    if (item.type === "group" && isPathBookmarkedIn(item.items, path)) {
      return true;
    }
  }
  return false;
}

/** Path check over the latest published snapshot. */
export function isPathBookmarked(path: string): boolean {
  return isPathBookmarkedIn(getBookmarksSnapshot(), path);
}

export function getAllGroupIds(items: BookmarkItem[]): string[] {
  const ids: string[] = [];
  for (const item of items) {
    if (item.type === "group") {
      ids.push(item.id, ...getAllGroupIds(item.items));
    }
  }
  return ids;
}

function mutate(
  transform: (items: BookmarkItem[]) => BookmarkItem[],
): Promise<BookmarkItem[]> {
  const atEpoch = epoch;
  const vaultPath = currentVaultPath();
  return enqueue(() => runMutation(transform, atEpoch, vaultPath));
}

async function runMutation(
  transform: (items: BookmarkItem[]) => BookmarkItem[],
  atEpoch: number,
  vaultPath: string | null,
): Promise<BookmarkItem[]> {
  let items: BookmarkItem[];
  try {
    items = await loadBookmarksFromBackend(resolveTransport());
  } catch (err) {
    console.error("[bookmarks] failed to load bookmarks:", err);
    return getBookmarksSnapshot();
  }
  if (isStale(atEpoch, vaultPath)) return getBookmarksSnapshot();
  const next = transform(items);
  try {
    await saveBookmarksToBackend(next, resolveTransport());
  } catch (err) {
    console.error("[bookmarks] failed to save bookmarks:", err);
    if (isStale(atEpoch, vaultPath)) return getBookmarksSnapshot();
    publish(items);
    return items;
  }
  if (isStale(atEpoch, vaultPath)) return getBookmarksSnapshot();
  publish(next);
  return next;
}

export async function addBookmark(
  itemData: BookmarkInput,
  targetGroupId?: string,
): Promise<void> {
  const newItem = {
    ...itemData,
    id: newItemId(itemData.type),
    ctime: Date.now(),
  } as BookmarkItem;
  await mutate((items) => addItemToTree(items, newItem, targetGroupId));
}

export async function createGroup(
  title = "New Group",
  parentGroupId?: string,
): Promise<string> {
  const newGroup: BookmarkGroupItem = {
    id: newItemId("group"),
    type: "group",
    title,
    ctime: Date.now(),
    items: [],
  };
  await mutate((items) => addItemToTree(items, newGroup, parentGroupId));
  return newGroup.id;
}

export async function removeBookmark(id: string): Promise<void> {
  await mutate((items) => removeItemFromTree(items, id));
}

export async function renameBookmark(id: string, title: string): Promise<void> {
  await mutate((items) => renameItemInTree(items, id, title));
}

export async function toggleBookmarkPath(
  path: string,
  type: "file" | "folder" = "file",
): Promise<void> {
  await mutate((items) => {
    if (isPathBookmarkedIn(items, path)) {
      const removeMatching = (nodes: BookmarkItem[]): BookmarkItem[] =>
        nodes
          .filter((item) => !pathMatches(item, path))
          .map((item) =>
            item.type === "group"
              ? { ...item, items: removeMatching(item.items) }
              : item,
          );
      return removeMatching(items);
    }
    const newItem = {
      type,
      path,
      id: newItemId(type),
      ctime: Date.now(),
    } as BookmarkItem;
    return [...items, newItem];
  });
}
