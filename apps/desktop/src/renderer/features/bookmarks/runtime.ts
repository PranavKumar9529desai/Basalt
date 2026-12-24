/**
 * Boot-safe runtime entry (ADR-0150): pure descriptor and activation only.
 * UI views remain behind the lazy `index.ts` entry.
 */
export interface BookmarksRuntimeActivation {
  readonly id: "bookmarks";
  dispose(): void;
}

export interface BookmarksRuntimeDescriptor {
  readonly id: "bookmarks";
  activate(): BookmarksRuntimeActivation;
}

export function activateBookmarksRuntime(): BookmarksRuntimeActivation {
  return {
    id: "bookmarks",
    dispose() {},
  };
}

export const bookmarksRuntimeDescriptor: BookmarksRuntimeDescriptor = {
  id: "bookmarks",
  activate: activateBookmarksRuntime,
};
