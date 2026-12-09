import { extensionOf } from "@workspace/utils";

const OFFICE_DOC_EXTENSIONS = new Set(["docx", "pptx", "xlsx", "odt"]);

/**
 * Short badge for a non-Markdown file: `BASE`/`CANVAS`/`PDF`/`DOC` for the
 * built-in workbench and document formats, otherwise the uppercase extension
 * (plugin leaves such as `.tldraw`). Markdown rows stay clean — no badge,
 * including compound marker suffixes (`.kanban.md`, `.excalidraw.md`) whose
 * `LeafIcon` already carries the distinction.
 */
export function getDocumentBadge(path: string): string | null {
  const ext = extensionOf(path);
  if (!ext || ext === "md" || ext === "markdown") return null;
  if (ext === "base") return "BASE";
  if (ext === "canvas") return "CANVAS";
  if (ext === "pdf") return "PDF";
  if (OFFICE_DOC_EXTENSIONS.has(ext)) return "DOC";
  return ext.toUpperCase();
}
