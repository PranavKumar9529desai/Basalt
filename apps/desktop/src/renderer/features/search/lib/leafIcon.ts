import type { ViewServices } from "@workspace/app-api";
import { resolveIconName, type IconName } from "@workspace/icons";
import { extensionOf } from "@workspace/utils";

const DOCUMENT_ICON_BY_EXTENSION: Record<string, string> = Object.freeze({
  pdf: "file-pdf",
  doc: "file-word",
  docx: "file-word",
  odt: "file-word",
  pptx: "presentation",
  odp: "presentation",
  xlsx: "file-spreadsheet",
  ods: "file-spreadsheet",
});

const FILE_TEXT_ICON: IconName = "file-text";

export type ViewRegistryLike = NonNullable<ViewServices["views"]>;

/**
 * Resolves the shared icon-registry name for a note or document surface,
 * honoring indexed leafKind, the injected view registry, and file extension
 * mappings in that order.
 */
export function leafIconName(
  path: string,
  leafKind?: string | null,
  views?: ViewRegistryLike,
): IconName {
  const explicitKind =
    leafKind && leafKind !== "markdown" ? leafKind : null;
  const documentName =
    explicitKind == null
      ? DOCUMENT_ICON_BY_EXTENSION[extensionOf(path)]
      : undefined;
  const viewType =
    explicitKind ?? views?.viewTypeForPath(path) ?? leafKind ?? "markdown";
  const descriptor = views?.get(viewType);
  return (
    resolveIconName(documentName) ??
    resolveIconName(descriptor?.glyph) ??
    FILE_TEXT_ICON
  );
}
