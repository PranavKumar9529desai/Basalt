/**
 * Boot-safe runtime entry (ADR-0150): vault-scoped bookmark service and
 * collapsed-group presentation store. UI dock components stay in `index.ts`.
 */
import type { DirectTransport } from "@workspace/platform";
import {
  createBookmarkService,
  type BookmarkService,
} from "./lib/bookmarkService";
import {
  createBookmarksCollapsedStore,
  type BookmarksCollapsedStore,
  type BookmarksCollapsedState,
} from "./lib/collapsedStore";

export interface BookmarksPresentation {
  readonly service: BookmarkService;
  readonly collapsed: BookmarksCollapsedStore;
  configure(options: BookmarksRuntimeOptions): void;
  reset(): void;
  dispose(): void;
}

export interface BookmarksRuntimeActivation {
  readonly id: "bookmarks";
  readonly name: "bookmarks";
  readonly service: BookmarkService;
  readonly controller: BookmarkService;
  readonly collapsed: BookmarksCollapsedStore;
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

export function createBookmarksPresentation(
  options: BookmarksRuntimeOptions = {},
): BookmarksPresentation {
  let getVaultPath = options.getVaultPath ?? (() => null);
  let getTransport =
    options.getTransport ??
    (() => {
      throw new Error("BookmarkService requires a transport");
    });
  const service = createBookmarkService({
    getVaultPath: () => getVaultPath(),
    getTransport: () => getTransport(),
  });
  const collapsed = createBookmarksCollapsedStore(() =>
    service.getAllGroupIds(service.getSnapshot()),
  );
  return {
    service,
    collapsed,
    configure(next): void {
      if (next.getVaultPath) getVaultPath = next.getVaultPath;
      if (next.getTransport) getTransport = next.getTransport;
    },
    reset(): void {
      service.reset();
      collapsed.getState().resetCollapsedGroups();
    },
    dispose(): void {
      service.dispose();
    },
  };
}

export function activateBookmarksRuntime(
  options?: BookmarksRuntimeOptions,
): BookmarksRuntimeActivation {
  const presentation = createBookmarksPresentation(options);
  let disposed = false;
  return {
    id: "bookmarks",
    name: "bookmarks",
    service: presentation.service,
    controller: presentation.service,
    collapsed: presentation.collapsed,
    reset: () => presentation.reset(),
    dispose: () => {
      if (disposed) return;
      disposed = true;
      presentation.dispose();
    },
  };
}

export const bookmarksRuntimeDescriptor: BookmarksRuntimeDescriptor = Object.freeze({
  id: "bookmarks",
  name: "bookmarks",
  activate: activateBookmarksRuntime,
});

export type { BookmarksCollapsedState };
export { createBookmarkGroupCommandDeclarations } from "./lib/commandDeclarations";
