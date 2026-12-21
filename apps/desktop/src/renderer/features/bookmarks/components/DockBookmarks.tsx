import { Icon } from "@workspace/ui/components/icons";
import { ToolbarIconButton } from "@workspace/ui/components/toolbar-icon-button";
import { getViewServices, subscribeViewServices } from "@workspace/views";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as bookmarkService from "../lib/bookmarkService";
import { useBookmarksStore } from "../store";
import type { BookmarkItem, BookmarksAppLike } from "../types";
import type { LeafMode } from "@workspace/utils";
import {
  BookmarkTree,
  collectCollisionTitles,
  countBookmarkLeaves,
} from "./BookmarkTree";

interface DockBookmarksProps {
  onOpenNote: (
    path: string,
    options?: { line?: number; mode?: LeafMode },
  ) => void;
  onOpenSearch?: (query: string) => void;
  onRevealFolder?: (path: string) => void;
  activePath?: string | null;
  app?: BookmarksAppLike;
}

export function DockBookmarks({
  onOpenNote,
  onOpenSearch,
  onRevealFolder,
  activePath,
  app,
}: DockBookmarksProps) {
  const collapseAllGroups = useBookmarksStore((s) => s.collapseAllGroups);
  const expandAllGroups = useBookmarksStore((s) => s.expandAllGroups);
  const resetPresentation = useBookmarksStore((s) => s.reset);

  const [items, setItems] = useState<BookmarkItem[]>(() =>
    bookmarkService.getBookmarksSnapshot(),
  );
  const [allCollapsed, setAllCollapsed] = useState(false);
  const vaultPathRef = useRef<string | null>(
    getViewServices()?.vaultPath ?? null,
  );

  useEffect(() => {
    let cancelled = false;
    const pull = () => {
      void bookmarkService.loadBookmarks().then((next) => {
        if (!cancelled) setItems(next);
      });
    };
    pull();

    const offs = [
      bookmarkService.subscribeBookmarks((next) => {
        if (!cancelled) setItems(next);
      }),
    ];
    if (app) {
      offs.push(
        app.events.on("vault:reset", () => {
          resetPresentation();
          setAllCollapsed(false);
          pull();
        }),
        app.events.on("bookmarks:changed", () => pull()),
      );
    }
    offs.push(
      subscribeViewServices(() => {
        const vaultPath = getViewServices()?.vaultPath ?? null;
        if (vaultPath === vaultPathRef.current) return;
        vaultPathRef.current = vaultPath;
        resetPresentation();
        setAllCollapsed(false);
        if (vaultPath !== null) {
          pull();
        } else if (!cancelled) {
          setItems([]);
        }
      }),
    );
    return () => {
      cancelled = true;
      for (const off of offs) off();
    };
  }, [app, resetPresentation]);

  const leafCount = useMemo(() => countBookmarkLeaves(items), [items]);
  const hasGroups = useMemo(
    () => bookmarkService.getAllGroupIds(items).length > 0,
    [items],
  );
  const collisionKeys = useMemo(() => collectCollisionTitles(items), [items]);

  const handleToggleCollapseAll = useCallback(() => {
    if (allCollapsed) {
      expandAllGroups();
      setAllCollapsed(false);
    } else {
      collapseAllGroups(bookmarkService.getAllGroupIds(items));
      setAllCollapsed(true);
    }
  }, [allCollapsed, collapseAllGroups, expandAllGroups, items]);

  const handleOpenItem = useCallback(
    (item: BookmarkItem, options?: { mode?: LeafMode }) => {
      if (item.type === "file") {
        onOpenNote(item.path, { mode: options?.mode });
      } else if (item.type === "heading") {
        onOpenNote(item.path, { mode: options?.mode });
      } else if (item.type === "search") {
        if (onOpenSearch) {
          onOpenSearch(item.query);
        }
      } else if (item.type === "folder") {
        if (onRevealFolder) {
          onRevealFolder(item.path);
        }
      }
    },
    [onOpenNote, onOpenSearch, onRevealFolder],
  );

  return (
    <div className="flex h-full min-h-0 flex-col text-[var(--sat-text-primary)]">
      <div className="flex h-8 shrink-0 items-center justify-between gap-2 px-2.5 pt-1 text-[var(--sat-text-muted)]">
        <span className="sat-type-micro tabular-nums">
          {leafCount > 0 ? (
            <>
              <span data-testid="bookmarks-total-count">{leafCount}</span>{" "}
              {leafCount === 1 ? "bookmark" : "bookmarks"}
            </>
          ) : (
            <span data-testid="bookmarks-total-count" className="sr-only">
              0
            </span>
          )}
        </span>
        <div className="flex shrink-0 items-center gap-0.5">
          <ToolbarIconButton
            size="icon"
            label="New bookmark group"
            onClick={() => void bookmarkService.createGroup("New Group")}
            className="h-6 w-6 hover:bg-[var(--sat-surface-2)]"
            icon={<Icon name="folder-plus" size={14} />}
          />
          {hasGroups && (
            <ToolbarIconButton
              size="icon"
              label={allCollapsed ? "Expand all groups" : "Collapse all groups"}
              onClick={handleToggleCollapseAll}
              className="h-6 w-6 hover:bg-[var(--sat-surface-2)]"
              icon={
                allCollapsed ? (
                  <Icon name="fold-down" size={14} />
                ) : (
                  <Icon name="fold" size={14} />
                )
              }
            />
          )}
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-1 pb-2 basalt-slim-scroll">
        {items.length === 0 ? (
          <div className="flex h-full min-h-0 flex-col items-center justify-center p-4 text-center sat-type-compact text-[var(--sat-text-muted)]">
            <Icon
              name="bookmark"
              size={24}
              className="mb-2 opacity-40 text-[var(--sat-text-muted)]"
            />
            <p className="font-medium text-[var(--sat-text-primary)] mb-1">
              No bookmarks
            </p>
            <p className="max-w-44 sat-type-label leading-relaxed">
              Bookmark notes, searches, and headings for quick access.
            </p>
          </div>
        ) : (
          <BookmarkTree
            items={items}
            onOpen={handleOpenItem}
            collisionKeys={collisionKeys}
            activePath={activePath}
          />
        )}
      </div>
    </div>
  );
}
