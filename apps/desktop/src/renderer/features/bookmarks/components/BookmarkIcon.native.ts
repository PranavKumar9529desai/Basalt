/**
 * Native bookmark glyph builder (ADR-0151): reuses the app's registered
 * view glyph for file bookmarks, falling back to the file-text icon.
 */
import { createIconSvg } from "@workspace/icons";
import type { ViewRegistryService } from "@workspace/app-api";
import type { BookmarkItem } from "../types";

export type BookmarkViewsLike = Pick<
  ViewRegistryService,
  "get" | "viewTypeForPath"
>;

const DEFAULT_CLASS = "size-3.5 shrink-0 text-[var(--sat-text-muted)]";

export function bookmarkGlyphName(
  item: BookmarkItem,
  views?: BookmarkViewsLike | null,
): string {
  if (item.type === "folder" || item.type === "group") return "folder";
  if (item.type === "search") return "search";
  if (item.type === "heading") return "hash";
  const viewType = views?.viewTypeForPath(item.path);
  const glyph = viewType ? views?.get(viewType)?.glyph : undefined;
  return glyph ?? "file-text";
}

export function createBookmarkIcon(
  item: BookmarkItem,
  views?: BookmarkViewsLike | null,
  className = DEFAULT_CLASS,
): SVGSVGElement | null {
  return createIconSvg(bookmarkGlyphName(item, views), {
    className,
    size: 14,
    stroke: 1.5,
  });
}
