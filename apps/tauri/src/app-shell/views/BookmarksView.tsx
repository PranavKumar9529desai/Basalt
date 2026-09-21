import { IconBookmark } from "@tabler/icons-react";

/**
 * Left-dock Bookmarks section (ADR-018 view registry).
 */
export function BookmarksView() {
  return (
    <div className="flex h-full min-h-0 flex-col items-center justify-center p-4 text-center text-xs text-[var(--sat-text-muted)]">
      <IconBookmark
        size={24}
        className="mb-2 opacity-50 text-[var(--sat-text-muted)]"
      />
      <p className="font-medium text-[var(--sat-text-primary)] mb-1">
        No Bookmarks
      </p>
      <p>Bookmark notes, searches, and headings for quick access.</p>
    </div>
  );
}
