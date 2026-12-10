/**
 * Derives an accessible label from a search placeholder: trim, strip a
 * trailing ellipsis (`...` or `\u2026`), trim again, then fall back to
 * `"Search"` for an empty result.
 */
export function deriveSearchLabel(placeholder: string | undefined | null): string {
  const stripped = (placeholder ?? "").trim().replace(/(?:\.\.\.|\u2026)$/, "").trim();
  return stripped || "Search";
}
