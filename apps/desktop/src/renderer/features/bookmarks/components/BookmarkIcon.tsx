import { Icon, resolveIcon } from "@workspace/ui/components/icons";
import { getViewServices } from "@workspace/views";
import type { BookmarkItem } from "../types";

const FILE_TEXT_ICON = resolveIcon("file-text")!;

export function BookmarkIcon({
  item,
  className = "size-3.5 shrink-0 text-[var(--sat-text-muted)]",
}: {
  item: BookmarkItem;
  className?: string;
}) {
  if (item.type === "folder" || item.type === "group") {
    return <Icon name="folder" className={className} size={14} stroke={1.5} />;
  }
  if (item.type === "search") {
    return <Icon name="search" className={className} size={14} stroke={1.5} />;
  }
  if (item.type === "heading") {
    return <Icon name="hash" className={className} size={14} stroke={1.5} />;
  }
  const views = getViewServices()?.views;
  const viewType = views?.viewTypeForPath(item.path);
  const ViewIcon = viewType
    ? ((views?.get(viewType)?.icon as typeof FILE_TEXT_ICON | undefined) ??
      FILE_TEXT_ICON)
    : FILE_TEXT_ICON;
  return <ViewIcon className={className} size={14} stroke={1.5} />;
}
