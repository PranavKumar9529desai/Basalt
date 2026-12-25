/**
 * Boot-safe runtime entry (ADR-0150): bookmark controller + activation.
 * UI dock components and the zustand presentation store stay in `index.ts`.
 */
import type { DirectTransport } from "@workspace/platform";
import {
  attachBookmarkService,
  createBookmarkService,
  type BookmarkService,
} from "./lib/bookmarkService";

export interface BookmarksRuntimeActivation {
  readonly id: "bookmarks";
  readonly name: "bookmarks";
  readonly service: BookmarkService;
  readonly controller: BookmarkService;
  reset(): void;
  dispose(): void;
}

export interface BookmarksRuntimeOptions {
  readonly getVaultPath?: () => string | null;
  readonly getTransport?: () => DirectTransport;
}

export interface BookmarksRuntimeDescriptor {
  readonly id: "bookmarks";
  readonly name: "bookmarks";
  activate(options?: BookmarksRuntimeOptions): BookmarksRuntimeActivation;
}

export function activateBookmarksRuntime(
  options?: BookmarksRuntimeOptions,
): BookmarksRuntimeActivation {
  const service = createBookmarkService({
    getVaultPath: options?.getVaultPath,
    getTransport: options?.getTransport,
  });
  const detach = attachBookmarkService(service);
  let disposed = false;
  return {
    id: "bookmarks",
    name: "bookmarks",
    service,
    controller: service,
    reset: () => service.reset(),
    dispose: () => {
      if (disposed) return;
      disposed = true;
      detach();
    },
  };
}

export const bookmarksRuntimeDescriptor: BookmarksRuntimeDescriptor = {
  id: "bookmarks",
  name: "bookmarks",
  activate: activateBookmarksRuntime,
};
