/**
 * Escape the HTML-significant characters for text placed in attribute values
 * and text nodes. The one copy shared by every DOM-html emitter in this
 * package (block widgets, task rows, tables, math errors).
 */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
