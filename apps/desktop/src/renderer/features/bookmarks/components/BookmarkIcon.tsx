import {
  IconFileText,
  IconFolder,
  IconHash,
  IconSearch,
} from "@tabler/icons-react";
import { viewRegistry } from "@workspace/views";
import type { BookmarkItem } from "../types";

export function BookmarkIcon({
  item,
  className = "size-3.5 shrink-0 text-[var(--sat-text-muted)]",
}: {
  item: BookmarkItem;
  className?: string;
}) {
  if (item.type === "folder" || item.type === "group") {
    return <IconFolder className={className} size={14} stroke={1.5} />;
  }
  if (item.type === "search") {
    return <IconSearch className={className} size={14} stroke={1.5} />;
  }
  if (item.type === "heading") {
    return <IconHash className={className} size={14} stroke={1.5} />;
  }
  const viewType = viewRegistry.viewTypeForPath(item.path);
  const Icon = viewType ? (viewRegistry.get(viewType)?.icon ?? IconFileText) : IconFileText;
  return <Icon className={className} size={14} stroke={1.5} />;
}
