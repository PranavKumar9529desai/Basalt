/**
 * Pick the entity a search hit points at.
 *
 * A reduced surface receives the hit's matched line, but each kind indexes a
 * different flat body (canvas: deduped card lines; kanban: lane titles + card
 * titles + continuation lines; calendar: the raw note text). Callers therefore
 * hand over every text form each entity owns, and this resolves the one the
 * index reported.
 *
 * Exact line equality wins over substring; the matched line wins over the typed
 * query. No match returns `null` — a surface should say "nothing focused"
 * rather than silently ring its first entity.
 */

export interface FocusCandidate {
  id: string;
  /** Every text form the index may report for this entity, unnormalised. */
  fields: string[];
}

export interface FocusTarget {
  /** The matched line the index reported. */
  matchText?: string | null;
  /** The user's query, used when the matched line was clamped or prefixed. */
  query?: string | null;
}

function normalize(value: string | null | undefined): string {
  return (value ?? "")
    .trim()
    // Search clamps long preview lines and appends an ellipsis
    // (`snippets.rs`), which would otherwise never match the entity's text.
    .replace(/(\.\.\.|…)$/, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

export function pickFocus(
  candidates: readonly FocusCandidate[],
  target: FocusTarget,
): string | null {
  if (candidates.length === 0) return null;
  const matchText = normalize(target.matchText);
  const query = normalize(target.query);
  if (!matchText && !query) return candidates[0]!.id;

  const matches = (
    candidate: FocusCandidate,
    needle: string,
    exact: boolean,
  ): boolean =>
    needle.length > 0 &&
    candidate.fields.some((field) => {
      const normalized = normalize(field);
      return exact ? normalized === needle : normalized.includes(needle);
    });

  // Matched line first, typed query second; exact before substring at each step.
  for (const exact of [true, false]) {
    const hit =
      candidates.find((candidate) => matches(candidate, matchText, exact)) ??
      candidates.find((candidate) => matches(candidate, query, exact));
    if (hit) return hit.id;
  }
  return null;
}
