const OFFICE_DOC_RE = /\.(docx|pptx|xlsx|odt)$/i;

/** Short badge for document formats that are not notes. */
export function getDocumentBadge(path: string): "PDF" | "DOC" | null {
  if (/\.pdf$/i.test(path)) return "PDF";
  if (OFFICE_DOC_RE.test(path)) return "DOC";
  return null;
}
