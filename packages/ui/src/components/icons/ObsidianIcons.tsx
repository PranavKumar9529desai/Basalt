import { Icon } from "./Icon";
import type { ObsidianGlyphName } from "@workspace/icons";

export type { ObsidianGlyphName };

export interface ObsidianIconProps {
  size?: number;
  stroke?: number;
  className?: string;
}

/** `lucide-files` — the file-explorer glyph. */
export function FilesViewIcon(props: ObsidianIconProps) {
  return <Icon name="files" {...props} />;
}

/** `lucide-bookmark` — the saved-command glyph. */
export function BookmarkIcon({
  filled = false,
  ...props
}: ObsidianIconProps & { filled?: boolean }) {
  return (
    <Icon
      name="bookmark"
      fill={filled ? "currentColor" : undefined}
      {...props}
    />
  );
}

/** `lucide-links-coming-in` — the Backlinks glyph. */
export function BacklinksViewIcon(props: ObsidianIconProps) {
  return <Icon name="links-coming-in" {...props} />;
}

/** `lucide-links-going-out` — the Outgoing links glyph. */
export function OutgoingLinksViewIcon(props: ObsidianIconProps) {
  return <Icon name="links-going-out" {...props} />;
}

/** `lucide-tags` — the Tags glyph (two tags, plus the punch hole). */
export function TagsViewIcon(props: ObsidianIconProps) {
  return <Icon name="tags" {...props} />;
}

/** `lucide-git-fork` — the Graph glyph. */
export function GraphViewIcon(props: ObsidianIconProps) {
  return <Icon name="git-fork" {...props} />;
}

/** `lucide-layout-dashboard` — the Canvas glyph. */
export function CanvasViewIcon(props: ObsidianIconProps) {
  return <Icon name="layout-dashboard" {...props} />;
}

/** `lucide-calendar-days` — the Calendar glyph. */
export function CalendarViewIcon(props: ObsidianIconProps) {
  return <Icon name="calendar-days" {...props} />;
}

/** `lucide-code-2` — the edit-block glyph. */
export function Code2Icon(props: ObsidianIconProps) {
  return <Icon name="code-2" {...props} />;
}

/** `lucide-zoom-in`. */
export function ZoomInIcon(props: ObsidianIconProps) {
  return <Icon name="zoom-in" {...props} />;
}

/** `lucide-zoom-out`. */
export function ZoomOutIcon(props: ObsidianIconProps) {
  return <Icon name="zoom-out" {...props} />;
}

/** `lucide-rotate-ccw` — reset. */
export function RotateCcwIcon(props: ObsidianIconProps) {
  return <Icon name="rotate-ccw" {...props} />;
}

/** `lucide-external-link`. */
export function ExternalLinkIcon(props: ObsidianIconProps) {
  return <Icon name="external-link" {...props} />;
}

/** `lucide-x`. */
export function XIcon(props: ObsidianIconProps) {
  return <Icon name="x" {...props} />;
}

/** `lucide-copy`. */
export function CopyIcon(props: ObsidianIconProps) {
  return <Icon name="copy" {...props} />;
}

/** `lucide-chevron-left`. */
export function ChevronLeftIcon(props: ObsidianIconProps) {
  return <Icon name="chevron-left" {...props} />;
}

/** `lucide-chevron-right`. */
export function ChevronRightIcon(props: ObsidianIconProps) {
  return <Icon name="chevron-right" {...props} />;
}
