import type { PickerCandidate } from "@workspace/ui/components/file-picker";
import {
  basename,
  dirname,
  isMarkdownPath,
  pathWithoutExt,
} from "@workspace/utils";

import { leafIconName, type ViewRegistryLike } from "./leafIcon";
import type { FileResult } from "../types";

/**
 * Canonical vault-relative display path: Markdown notes omit their trailing
 * Markdown extension, while every non-Markdown entry keeps its distinguishing
 * extension (`.base`, `.canvas`, `.pdf`, `.docx`, …). Uses the shared path
 * utilities.
 */
function displayPath(path: string): string {
  return isMarkdownPath(path) ? pathWithoutExt(path) : path;
}

/**
 * Project one suggest result into the file picker's declarative row shape.
 * Every row carries the path's leaf-icon descriptor (honoring `leafKind` first,
 * then the registered view for the path). No format badge: the title already
 * names the format — Markdown rows show the clean stem, non-Markdown rows
 * keep their extension (`Projects.base`, `paper.pdf`) — repeating it as a
 * badge would say the same thing twice in one row.
 *
 * `highlights` are byte offsets into the string named by `indicesBasis`, so
 * the title is that exact string minus only a trailing Markdown extension
 * (earlier offsets stay valid): title-basis rows show the path's basename
 * display text, while path-basis rows show the full vault-relative path so
 * folder-segment matches stay aligned.
 */
export function toPickerCandidate(
  result: FileResult,
  views?: ViewRegistryLike,
): PickerCandidate {
  const folder = result.folder ?? dirname(result.path);
  const onPathBasis = result.indicesBasis === "path";
  const displayName = onPathBasis
    ? displayPath(result.path)
    : basename(displayPath(result.path));

  return candidate({
    path: result.path,
    title: displayName,
    subtitle: onPathBasis ? undefined : folder,
    leafKind: result.leafKind,
    highlights: result.indices,
    views,
  });
}

/**
 * Project a bare vault path — a recent with no suggest result behind it —
 * into the same row shape: canonical display title for every format (Markdown
 * stems omit `.md`/`.markdown`; non-Markdown keeps its extension), with the
 * containing folder as the disambiguating subtitle. No content-classified
 * leafKind is known for a bare path, so the icon resolves from the path alone.
 */
export function toPickerCandidateForPath(
  path: string,
  views?: ViewRegistryLike,
): PickerCandidate {
  return candidate({
    path,
    title: basename(displayPath(path)),
    subtitle: dirname(path),
    leafKind: undefined,
    highlights: undefined,
    views,
  });
}

function candidate(parts: {
  path: string;
  title: string;
  subtitle?: string;
  leafKind?: FileResult["leafKind"];
  highlights?: readonly number[];
  views?: ViewRegistryLike;
}): PickerCandidate {
  return {
    id: parts.path,
    title: parts.title,
    subtitle: parts.subtitle,
    leading: leafIconName(parts.path, parts.leafKind, parts.views),
    highlights: parts.highlights,
  };
}
