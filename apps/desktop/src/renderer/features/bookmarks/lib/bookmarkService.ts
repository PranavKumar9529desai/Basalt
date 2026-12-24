import type { DirectTransport } from "@workspace/platform";
import { getViewServices, getViewTransport } from "@workspace/views";
import {
  loadBookmarksFromBackend,
  saveBookmarksToBackend,
} from "./persistence";
import type { BookmarkGroupItem, BookmarkInput, BookmarkItem } from "../types";

/** Stable empty snapshot for vault-mismatch reads (`useSyncExternalStore` identity). */
const EMPTY_BOOKMARKS: BookmarkItem[] = [];

export interface BookmarkServiceOptions {
  getVaultPath?: () => string | null;
  getTransport?: () => DirectTransport;
  load?: (transport: DirectTransport) => Promise<BookmarkItem[]>;
  save?: (items: BookmarkItem[], transport: DirectTransport) => Promise<void>;
  now?: () => number;
  nextId?: (type: string) => string;
}

function defaultVaultPath(): string | null {
  return getViewServices()?.vaultPath ?? null;
}

/** Hub transport when the shell installed view services; the boot
 *  transport otherwise (same instance in production). */
function defaultTransport(): DirectTransport {
  return getViewServices()?.directTransport ?? getViewTransport();
}

function defaultItemId(type: string): string {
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
      return {
        ...item,
        items: addItemToTree(item.items, newItem, targetGroupId),
      };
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
    (item.type === "file" ||
      item.type === "folder" ||
      item.type === "heading") &&
    (item.path === path ||
      item.path.endsWith(`/${path}`) ||
      path.endsWith(`/${item.path}`))
  );
}

/** Path check over a supplied item tree. */
export function isPathBookmarkedIn(
  items: BookmarkItem[],
  path: string,
): boolean {
  for (const item of items) {
    if (pathMatches(item, path)) return true;
    if (item.type === "group" && isPathBookmarkedIn(item.items, path)) {
      return true;
    }
  }
  return false;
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

/**
 * Vault-scoped bookmark controller. Owns the snapshot, subscribers, epoch
 * fencing, and the serial operation queue for one vault lifetime; call
 * `reset()` on in-vault resets and `dispose()` on vault teardown.
 */
export class BookmarkService {
  private readonly getVaultPath: () => string | null;
  private readonly getTransport: () => DirectTransport;
  private readonly loadBackend: (
    transport: DirectTransport,
  ) => Promise<BookmarkItem[]>;
  private readonly saveBackend: (
    items: BookmarkItem[],
    transport: DirectTransport,
  ) => Promise<void>;
  private readonly now: () => number;
  private readonly nextId: (type: string) => string;

  private snapshot: BookmarkItem[] = EMPTY_BOOKMARKS;
  private snapshotVaultPath: string | null = null;
  private epoch = 0;
  private readonly listeners = new Set<(items: BookmarkItem[]) => void>();
  private chain: Promise<unknown> = Promise.resolve();
  private disposed = false;

  constructor(options: BookmarkServiceOptions = {}) {
    this.getVaultPath = options.getVaultPath ?? defaultVaultPath;
    this.getTransport = options.getTransport ?? defaultTransport;
    this.loadBackend = options.load ?? loadBookmarksFromBackend;
    this.saveBackend = options.save ?? saveBookmarksToBackend;
    this.now = options.now ?? (() => Date.now());
    this.nextId = options.nextId ?? defaultItemId;
  }

  private publish(
    items: BookmarkItem[],
    vaultPath: string | null = this.getVaultPath(),
  ): void {
    if (this.disposed) return;
    this.snapshot = items;
    this.snapshotVaultPath = vaultPath;
    for (const listener of this.listeners) listener(items);
  }

  /** Latest published snapshot, scoped to the current vault. */
  getSnapshot(): BookmarkItem[] {
    if (this.disposed) return EMPTY_BOOKMARKS;
    return this.snapshotVaultPath === this.getVaultPath()
      ? this.snapshot
      : EMPTY_BOOKMARKS;
  }

  subscribe(listener: (items: BookmarkItem[]) => void): () => void {
    if (this.disposed) return () => {};
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Drop the snapshot and fence in-flight pulls/mutations for this vault. */
  reset(): void {
    if (this.disposed) return;
    this.epoch += 1;
    this.chain = Promise.resolve();
    this.publish(EMPTY_BOOKMARKS);
  }

  /** Tear down completely: drop listeners, snapshot, queue, and fencing. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.epoch += 1;
    this.listeners.clear();
    this.snapshot = EMPTY_BOOKMARKS;
    this.snapshotVaultPath = null;
    this.chain = Promise.resolve();
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.chain.then(task, task);
    this.chain = run.catch(() => {});
    return run;
  }

  private isStale(atEpoch: number, vaultPath: string | null): boolean {
    return (
      this.disposed ||
      atEpoch !== this.epoch ||
      this.getVaultPath() !== vaultPath
    );
  }

  /** Pulls bookmark items through the platform query and publishes them. */
  load(): Promise<BookmarkItem[]> {
    const atEpoch = this.epoch;
    const vaultPath = this.getVaultPath();
    return this.enqueue(async () => {
      if (this.isStale(atEpoch, vaultPath)) return this.getSnapshot();
      try {
        const items = await this.loadBackend(this.getTransport());
        if (this.isStale(atEpoch, vaultPath)) return this.getSnapshot();
        this.publish(items, vaultPath);
        return items;
      } catch (err) {
        console.error("[bookmarks] failed to load bookmarks:", err);
        return this.getSnapshot();
      }
    });
  }

  private mutate(
    transform: (items: BookmarkItem[]) => BookmarkItem[],
  ): Promise<BookmarkItem[]> {
    const atEpoch = this.epoch;
    const vaultPath = this.getVaultPath();
    return this.enqueue(async () => {
      if (this.isStale(atEpoch, vaultPath)) return this.getSnapshot();
      let items: BookmarkItem[];
      try {
        items = await this.loadBackend(this.getTransport());
      } catch (err) {
        console.error("[bookmarks] failed to load bookmarks:", err);
        return this.getSnapshot();
      }
      if (this.isStale(atEpoch, vaultPath)) return this.getSnapshot();
      const next = transform(items);
      this.publish(next, vaultPath);
      try {
        await this.saveBackend(next, this.getTransport());
      } catch (err) {
        console.error("[bookmarks] failed to save bookmarks:", err);
        if (this.isStale(atEpoch, vaultPath)) return this.getSnapshot();
        this.publish(items, vaultPath);
        return items;
      }
      if (this.isStale(atEpoch, vaultPath)) return this.getSnapshot();
      return next;
    });
  }

  async addBookmark(
    itemData: BookmarkInput,
    targetGroupId?: string,
  ): Promise<void> {
    const newItem = {
      ...itemData,
      id: this.nextId(itemData.type),
      ctime: this.now(),
    } as BookmarkItem;
    await this.mutate((items) => addItemToTree(items, newItem, targetGroupId));
  }

  async createGroup(
    title = "New Group",
    parentGroupId?: string,
  ): Promise<string> {
    const newGroup: BookmarkGroupItem = {
      id: this.nextId("group"),
      type: "group",
      title,
      ctime: this.now(),
      items: [],
    };
    await this.mutate((items) => addItemToTree(items, newGroup, parentGroupId));
    return newGroup.id;
  }

  async removeBookmark(id: string): Promise<void> {
    await this.mutate((items) => removeItemFromTree(items, id));
  }

  async renameBookmark(id: string, title: string): Promise<void> {
    await this.mutate((items) => renameItemInTree(items, id, title));
  }

  async toggleBookmarkPath(
    path: string,
    type: "file" | "folder" = "file",
  ): Promise<void> {
    await this.mutate((items) => {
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
        id: this.nextId(type),
        ctime: this.now(),
      } as BookmarkItem;
      return [...items, newItem];
    });
  }
}

export function createBookmarkService(
  options: BookmarkServiceOptions = {},
): BookmarkService {
  return new BookmarkService(options);
}

// Legacy facade: old call sites and the temporary bridge import standalone
// functions. All state lives on the attached/default vault-scoped service
// instance; teardown clears the attachment and disposes the instance.
let activeService: BookmarkService | null = null;

/** Attach the active vault's service; returns a disposer for runtime teardown. */
export function attachBookmarkService(service: BookmarkService): () => void {
  const previous = activeService;
  if (previous && previous !== service) previous.dispose();
  activeService = service;
  return () => {
    if (activeService === service) {
      activeService = null;
      service.dispose();
    }
  };
}

/** Detach (and dispose) the active service, optionally only if it matches. */
export function detachBookmarkService(service?: BookmarkService): void {
  if (!activeService) return;
  if (service && activeService !== service) return;
  const current = activeService;
  activeService = null;
  current.dispose();
}

function currentService(): BookmarkService {
  if (!activeService) activeService = new BookmarkService();
  return activeService;
}

/** Latest published snapshot, scoped to the installed vault. */
export function getBookmarksSnapshot(): BookmarkItem[] {
  return activeService ? activeService.getSnapshot() : EMPTY_BOOKMARKS;
}

export function subscribeBookmarks(
  listener: (items: BookmarkItem[]) => void,
): () => void {
  return currentService().subscribe(listener);
}

/** Drops the snapshot and invalidates in-flight pulls and mutations. */
export function resetBookmarks(): void {
  activeService?.reset();
}

/** Pulls bookmark items through the platform query and publishes them. */
export function loadBookmarks(): Promise<BookmarkItem[]> {
  return currentService().load();
}

/** Path check over the latest published snapshot. */
export function isPathBookmarked(path: string): boolean {
  return isPathBookmarkedIn(getBookmarksSnapshot(), path);
}

export async function addBookmark(
  itemData: BookmarkInput,
  targetGroupId?: string,
): Promise<void> {
  await currentService().addBookmark(itemData, targetGroupId);
}

export async function createGroup(
  title = "New Group",
  parentGroupId?: string,
): Promise<string> {
  return await currentService().createGroup(title, parentGroupId);
}

export async function removeBookmark(id: string): Promise<void> {
  await currentService().removeBookmark(id);
}

export async function renameBookmark(id: string, title: string): Promise<void> {
  await currentService().renameBookmark(id, title);
}

export async function toggleBookmarkPath(
  path: string,
  type: "file" | "folder" = "file",
): Promise<void> {
  await currentService().toggleBookmarkPath(path, type);
}
