import { resolveIcon } from "@workspace/ui/components/icons";
import { extensionOf } from "@workspace/utils";
import { memo } from "react";
import { getViewServices } from "@workspace/views";

export interface LeafIconProps {
  path: string;
  leafKind?: string | null;
  className?: string;
  size?: number;
  stroke?: number;
}

const FILE_TEXT_ICON = resolveIcon("file-text")!;

/**
 * Document formats share the generic asset view, whose photo icon would
 * mislabel them as images in a picker row. Resolve them by extension to
 * their own document glyphs instead.
 */
const DOCUMENT_ICON_BY_EXTENSION: Record<string, string> = {
  pdf: "file-pdf",
  doc: "file-word",
  docx: "file-word",
  odt: "file-word",
  pptx: "presentation",
  odp: "presentation",
  xlsx: "file-spreadsheet",
  ods: "file-spreadsheet",
};

const DOCUMENT_ICONS: Record<
  string,
  NonNullable<ReturnType<typeof resolveIcon>>
> = Object.fromEntries(
  Object.entries(DOCUMENT_ICON_BY_EXTENSION).flatMap(([ext, name]) => {
    const icon = resolveIcon(name);
    return icon ? [[ext, icon]] : [];
  }),
);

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
  const explicitKind =
    leafKind && leafKind !== "markdown" ? leafKind : null;
  const documentIcon =
    explicitKind == null ? DOCUMENT_ICONS[extensionOf(path)] : undefined;
  const views = getViewServices()?.views;
  const viewType =
    explicitKind ?? views?.viewTypeForPath(path) ?? leafKind ?? "markdown";
  const descriptor = views?.get(viewType);
  const Icon =
    documentIcon ??
    (descriptor?.icon as typeof FILE_TEXT_ICON | undefined) ??
    FILE_TEXT_ICON;

  return (
    <Icon
      className={className}
      size={size}
      stroke={stroke}
      aria-hidden="true"
    />
  );
});
