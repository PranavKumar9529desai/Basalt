import type { PickerCandidate } from "@workspace/ui/components/file-picker";
import { stemOf } from "@workspace/ui";
import { basename, dirname, isNotePath } from "@workspace/utils";

import { LeafIcon } from "../components/LeafIcon";
import type { FileResult } from "../types";

/**
 * Project one suggest result into the file picker's declarative row shape.
 * Every row carries the path's `LeafIcon` (honoring `leafKind` first, then
 * the registered view for the path). No format badge: the title already
 * names the format — `.md` rows show the clean stem, non-Markdown rows
 * keep their extension (`Projects.base`, `paper.pdf`) — repeating it as a
 * badge would say the same thing twice in one row.
 *
 * `highlights` are byte offsets into the string named by `indicesBasis`, so
 * the title is that exact string: `Suggestion.title` for title-basis
 * rows (full name for assets, so extension matches land), and the full
 * vault-relative path for path-basis rows (so folder-segment matches do
 * not shift).
 */
export function toPickerCandidate(result: FileResult): PickerCandidate {
  const folder = result.folder ?? dirname(result.path);
  const onPathBasis = result.indicesBasis === "path";
  const displayName = onPathBasis
    ? result.path
    : result.title || stemOf(result.path);

  return candidate({
    path: result.path,
    title: displayName,
    subtitle: onPathBasis ? undefined : folder,
    leafKind: result.leafKind,
    highlights: result.indices,
  });
}

/**
 * Project a bare vault path — a recent with no suggest result behind it —
 * into the same row shape. The title mirrors the suggester's: stem for
 * notes, full name for assets (so a recent "Projects.base" keeps its
 * extension). No content-classified leafKind is known for a bare path, so
 * the icon resolves from the path alone.
 */
export function toPickerCandidateForPath(path: string): PickerCandidate {
  return candidate({
    path,
    title: isNotePath(path) ? stemOf(path) : basename(path),
    subtitle: dirname(path),
    leafKind: undefined,
    highlights: undefined,
  });
}

function candidate(parts: {
  path: string;
  title: string;
  subtitle?: string;
  leafKind?: FileResult["leafKind"];
  highlights?: readonly number[];
}): PickerCandidate {
  return {
    id: parts.path,
    title: parts.title,
    subtitle: parts.subtitle,
    leading: <LeafIcon path={parts.path} leafKind={parts.leafKind} />,
    highlights: parts.highlights,
  };
}
