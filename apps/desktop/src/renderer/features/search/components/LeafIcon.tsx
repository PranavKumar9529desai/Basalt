import { resolveIcon } from "@workspace/ui/components/icons";
import { memo } from "react";
import { viewRegistry } from "@workspace/views";

export interface LeafIconProps {
  path: string;
  leafKind?: string | null;
  className?: string;
  size?: number;
  stroke?: number;
}

const OFFICE_DOC_RE = /\.(docx|pptx|xlsx|odt)$/i;
const FILE_TEXT_ICON = resolveIcon("file-text")!;

export function getDocumentBadge(path: string): "PDF" | "DOC" | null {
  if (/\.pdf$/i.test(path)) return "PDF";
  if (OFFICE_DOC_RE.test(path)) return "DOC";
  return null;
}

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
  const viewType =
    (leafKind && leafKind !== "markdown" ? leafKind : null) ??
    viewRegistry.viewTypeForPath(path) ??
    leafKind ??
    "markdown";
  const descriptor = viewRegistry.get(viewType);
  const Icon = descriptor?.icon ?? FILE_TEXT_ICON;

  return (
    <Icon
      className={className}
      size={size}
      stroke={stroke}
      aria-hidden="true"
    />
  );
});
