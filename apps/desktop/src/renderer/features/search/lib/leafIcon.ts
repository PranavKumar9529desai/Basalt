import { resolveIconName, type IconName } from "@workspace/ui/components/icons";
import { extensionOf } from "@workspace/utils";
import { getViewServices } from "@workspace/views";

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

const FILE_TEXT_ICON: IconName = "file-text";

/**
 * Resolves the shared icon-registry name for a note or document surface,
 * honoring both indexed leafKind and file extension mappings.
 */
export function leafIconName(
  path: string,
  leafKind?: string | null,
): IconName {
  const explicitKind =
    leafKind && leafKind !== "markdown" ? leafKind : null;
  const documentName =
    explicitKind == null
      ? DOCUMENT_ICON_BY_EXTENSION[extensionOf(path)]
      : undefined;
  const views = getViewServices()?.views;
  const viewType =
    explicitKind ?? views?.viewTypeForPath(path) ?? leafKind ?? "markdown";
  const descriptor = views?.get(viewType);
  return (
    resolveIconName(documentName) ??
    resolveIconName(descriptor?.glyph) ??
    FILE_TEXT_ICON
  );
}
