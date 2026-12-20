import { resolveIcon } from "@workspace/ui/components/icons";
import { createElement, memo } from "react";
import { leafIconName } from "../lib/leafIcon";

export interface LeafIconProps {
  path: string;
  leafKind?: string | null;
  className?: string;
  size?: number;
  stroke?: number;
}

const FILE_TEXT_ICON = resolveIcon("file-text")!;

/**
 * Generic leading icon for note and document surfaces in search/switcher.
 * Resolves icon from leafRegistry (ADR-011), honoring both indexed leafKind
 * and file extension mappings.
 */
export const LeafIcon = memo(function LeafIcon({
  path,
  leafKind,
  className = "size-4 shrink-0 text-[var(--sat-text-muted)]",
  size = 16,
  stroke = 1.5,
}: LeafIconProps) {
  const icon = resolveIcon(leafIconName(path, leafKind)) ?? FILE_TEXT_ICON;
  return createElement(icon, {
    className,
    size,
    stroke,
    "aria-hidden": "true",
  });
});
