import {
  commandDeclaration,
  type CommandDeclaration,
  type CommandPaletteOption,
  type CommandPaletteStep,
} from "@workspace/commands/pure";
import { getActiveCommands } from "../actions/activeServices";
import { basename, dirname } from "@workspace/utils/pure";
import type {
  BookmarkGroupItem,
  BookmarkInput,
  BookmarkItem,
} from "../../features/bookmarks";
import { getVaultPresentation } from "../app/vaultPresentation";

function bookmarksService() {
  return getVaultPresentation().bookmarks.service;
}
function bookmarksSnapshot() {
  return bookmarksService().getSnapshot();
}
function addBookmark(item: BookmarkInput, groupId?: string): Promise<void> {
  return bookmarksService().addBookmark(item, groupId);
}
function createGroup(title: string): Promise<string> {
  return bookmarksService().createGroup(title);
}
function isPathBookmarked(path: string): boolean {
  return bookmarksService().isPathBookmarked(path);
}
function toggleBookmarkPath(path: string, type: "file" | "folder" = "file"): Promise<void> {
  return bookmarksService().toggleBookmarkPath(path, type);
}
import { getAppRuntime } from "../actions/appRuntimeRef";
import { resolveActiveTab } from "../actions/activeEditor";
import { openNote, revealFolder } from "../actions/workspaceActions";
import { getActiveNote } from "../hooks/useActiveNote";

type BookmarkKind = "note" | "folder" | "search";

function activeSearchQuery(): string | null {
  const search = getAppRuntime()?.app.search;
  if (!search) return null;
  const { searchQuery, dockSearchQuery } = search.getState();
  return searchQuery.trim() || dockSearchQuery.trim() || null;
}

function activeFilePath(): string | null {
  return getActiveNote()?.path ?? null;
}

function bookmarkInputFor(kind: BookmarkKind): BookmarkInput | null {
  if (kind === "search") {
    const query = activeSearchQuery();
    return query ? { type: "search", query } : null;
  }
  const tab = resolveActiveTab();
  // View-addressed tabs (New tab, graph) name no vault file.
  if (!tab || tab.path.startsWith("view://")) return null;
  const path = tab.path.trim();
  if (!path) return null;
  if (kind === "folder") {
    const folder = dirname(path);
    return folder ? { type: "folder", path: folder } : null;
  }
  return { type: "file", path };
}

function flattenGroups(items: BookmarkItem[]): BookmarkGroupItem[] {
  const groups: BookmarkGroupItem[] = [];
  for (const item of items) {
    if (item.type === "group") {
      groups.push(item);
      groups.push(...flattenGroups(item.items));
    }
  }
  return groups;
}

function openBookmarkPalette(id: string): void {
  getActiveCommands()?.execute("command-palette:open", id);
}

function createTitleStep(input: BookmarkInput, groupId?: string): CommandPaletteStep {
  return {
    id: "bookmarks:custom-title",
    title: "Custom bookmark title",
    placeholder: "Type a title, or leave empty to use the default…",
    emptyText: "Press Enter to bookmark.",
    inputMode: true,
    loadItems: () => [
      {
        id: "bookmarks:confirm-title",
        name: "Bookmark here",
        onSelect: (query) => {
          const title = (query ?? "").trim();
          void addBookmark(title ? { ...input, title } : input, groupId);
        },
      },
    ],
  };
}

function createGroupNameStep(input: BookmarkInput): CommandPaletteStep {
  return {
    id: "bookmarks:new-group-name",
    title: "New bookmark group",
    placeholder: "Name the new group…",
    inputMode: true,
    loadItems: () => [
      {
        id: "bookmarks:confirm-new-group",
        name: "Create group",
        onSelect: async (query) => {
          const title = (query ?? "").trim() || "New Group";
          const groupId = await createGroup(title);
          return createTitleStep(input, groupId);
        },
      },
    ],
  };
}

function createGroupPickerStep(input: BookmarkInput, kind: BookmarkKind): CommandPaletteStep {
  return {
    id: `bookmarks:pick-group:${kind}`,
    title: "Bookmark in group",
    placeholder: "Pick a bookmark group…",
    emptyText: "No bookmark groups yet.",
    loadItems: () => {
      const options: CommandPaletteOption[] = [
        {
          id: "bookmarks:root",
          name: "Bookmarks root",
          category: "Group",
          onSelect: () => createTitleStep(input),
        },
        ...flattenGroups(bookmarksSnapshot()).map((group) => ({
          id: group.id,
          name: group.title,
          category: "Group",
          onSelect: () => createTitleStep(input, group.id),
        })),
        {
          id: "bookmarks:new-group",
          name: "Create new group",
          category: "Group",
          onSelect: () => createGroupNameStep(input),
        },
      ];
      return options;
    },
  };
}

function createOpenBookmarkStep(): CommandPaletteStep {
  return {
    id: "bookmarks:open-item",
    title: "Open bookmark",
    placeholder: "Select a bookmarked item…",
    emptyText: "No bookmarks yet.",
    loadItems: () => {
      const options: CommandPaletteOption[] = [];
      const collect = (items: BookmarkItem[]): void => {
        for (const item of items) {
          if (item.type === "group") {
            collect(item.items);
            continue;
          }
          const name =
            item.title ?? (item.type === "search" ? item.query : basename(item.path));
          options.push({
            id: item.id,
            name,
            category: item.type,
            onSelect: () => {
              if (item.type === "file") void openNote(item.path);
              else if (item.type === "heading")
                void openNote(item.path, { subpath: item.subpath });
              else if (item.type === "search")
                void getAppRuntime()?.app.search?.getState().openSearchWithQuery(item.query);
              else if (item.type === "folder") revealFolder(item.path);
            },
          });
        }
      };
      collect(bookmarksSnapshot());
      return options;
    },
  };
}

export function bookmarksCommandDeclarations(): CommandDeclaration[] {
  const bookmarking = (
    id: CommandDeclaration["id"],
    kind: BookmarkKind,
  ): CommandDeclaration =>
    commandDeclaration(id, {
      available: () => bookmarkInputFor(kind) !== null,
      action: () => openBookmarkPalette(id),
      paletteStep: () => {
        const input = bookmarkInputFor(kind);
        return input ? createGroupPickerStep(input, kind) : undefined;
      },
    });

  return [
    bookmarking("bookmarks:bookmark-active", "note"),
    bookmarking("bookmarks:bookmark-folder", "folder"),
    bookmarking("bookmarks:bookmark-search", "search"),
    commandDeclaration("bookmarks:open", {
      available: () => true,
      action: () => openBookmarkPalette("bookmarks:open"),
      paletteStep: createOpenBookmarkStep,
    }),
    commandDeclaration("bookmarks:remove-active", {
      available: () => {
        const path = activeFilePath();
        return Boolean(path && isPathBookmarked(path));
      },
      action: () => {
        const path = activeFilePath();
        if (!path) return;
        void toggleBookmarkPath(path, "file");
      },
    }),
  ];
}
