import { commandService, type CommandPaletteOption, type CommandPaletteStep } from "@workspace/commands";
import { basename, dirname } from "@workspace/utils";
import {
  useBookmarksStore,
  type BookmarkGroupItem,
  type BookmarkInput,
  type BookmarkItem,
} from "../../features/bookmarks";
import { useSearchStore } from "../../features/search";
import { resolveActiveTab } from "../actions/activeEditor";
import { openNote, revealFolder } from "../actions/workspaceActions";

type BookmarkKind = "note" | "folder" | "search";

function activeSearchQuery(): string | null {
  const { searchQuery, dockSearchQuery } = useSearchStore.getState();
  return searchQuery.trim() || dockSearchQuery.trim() || null;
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
  commandService.execute("command-palette:open", id);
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
          void useBookmarksStore
            .getState()
            .addBookmark(title ? { ...input, title } : input, groupId);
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
        ...flattenGroups(useBookmarksStore.getState().items).map((group) => ({
          id: group.id,
          name: group.title,
          category: "Group",
          onSelect: () => createTitleStep(input, group.id),
        })),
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
                void useSearchStore.getState().openSearchWithQuery(item.query);
              else if (item.type === "folder") revealFolder(item.path);
            },
          });
        }
      };
      collect(useBookmarksStore.getState().items);
      return options;
    },
  };
}

let registered = false;

/** Registers cross-feature bookmark commands. Idempotent; called from the boot manifest. */
export function registerBookmarkCommands(): void {
  if (registered) return;
  registered = true;

  const registerBookmarking = (id: string, kind: BookmarkKind): void => {
    commandService.registerCommand(
      id,
      undefined,
      (checking) => {
        if (!bookmarkInputFor(kind)) return false;
        if (!checking) openBookmarkPalette(id);
        return true;
      },
    );
    commandService.registerStepProvider(id, () => {
      const input = bookmarkInputFor(kind);
      return input ? createGroupPickerStep(input, kind) : undefined;
    });
  };

  registerBookmarking("bookmarks:bookmark-active", "note");
  registerBookmarking("bookmarks:bookmark-folder", "folder");
  registerBookmarking("bookmarks:bookmark-search", "search");

  commandService.registerCommand(
    "bookmarks:open",
    undefined,
    (checking) => {
      if (!checking) openBookmarkPalette("bookmarks:open");
      return true;
    },
  );
  commandService.registerStepProvider("bookmarks:open", createOpenBookmarkStep);

  commandService.registerCommand(
    "bookmarks:remove-active",
    undefined,
    (checking) => {
      const path = resolveActiveTab()?.path;
      if (!path || !useBookmarksStore.getState().isPathBookmarked(path)) return false;
      if (!checking) void useBookmarksStore.getState().toggleBookmarkPath(path, "file");
      return true;
    },
  );
}
