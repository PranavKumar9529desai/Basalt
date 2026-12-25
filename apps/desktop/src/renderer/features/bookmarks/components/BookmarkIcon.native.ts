/**
 * Native bookmark glyph builder (ADR-0151): reuses the app's registered
 * view glyph for file bookmarks, falling back to the file-text icon.
 */
import { createIconSvg } from "@workspace/icons";
import { getViewServices } from "@workspace/views";
import type { BookmarkItem } from "../types";

const DEFAULT_CLASS = "size-3.5 shrink-0 text-[var(--sat-text-muted)]";

export function createBookmarkIcon(
  item: BookmarkItem,
  className = DEFAULT_CLASS,
): SVGSVGElement | null {
  if (item.type === "folder" || item.type === "group") {
    return createIconSvg("folder", { className, size: 14, stroke: 1.5 });
  }
  if (item.type === "search") {
    return createIconSvg("search", { className, size: 14, stroke: 1.5 });
  }
  if (item.type === "heading") {
    return createIconSvg("hash", { className, size: 14, stroke: 1.5 });
  }
  const views = getViewServices()?.views;
  const viewType = views?.viewTypeForPath(item.path);
  const glyph = viewType ? views?.get(viewType)?.glyph : undefined;
  return createIconSvg(glyph ?? "file-text", {
    className,
    size: 14,
    stroke: 1.5,
  });
}
