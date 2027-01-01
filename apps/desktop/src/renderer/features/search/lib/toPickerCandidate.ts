import { resolveIconName } from "@workspace/icons";
import type { PickerCandidate } from "@workspace/ui/components/file-picker";
import { basenameWithoutMd, dirname, pathWithoutMd } from "@workspace/utils";

import type { ViewRegistryLike } from "../types";
import type { FileResult } from "../types";

/**
 * Project one suggest result into the file picker's declarative row shape.
 * Every row carries the path's leaf-icon descriptor (honoring `leafKind` first,
 * then the registered view for the path). No format badge: the title already
 * names the format — Markdown rows show the Obsidian label with only `.md`
 * omitted, non-Markdown rows keep their extension (`Projects.base`,
 * `paper.pdf`) — repeating it as a badge would say the same thing twice in one
 * row.
 *
 * `highlights` are byte offsets into the string named by `indicesBasis`, so
 * the title is that exact string minus only a trailing `.md` (earlier offsets
 * stay valid): title-basis rows show the Obsidian basename label, while
 * path-basis rows show the full vault-relative path so folder-segment matches
 * stay aligned.
 */
export function toPickerCandidate(
  result: FileResult,
  views?: ViewRegistryLike,
): PickerCandidate {
  const folder = result.folder ?? dirname(result.path);
  const onPathBasis = result.indicesBasis === "path";
  const displayName = onPathBasis
    ? pathWithoutMd(result.path)
    : basenameWithoutMd(result.path);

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
 * into the same row shape — canonical Obsidian display title for every format
 * (`.md` omitted, compound suffixes and `.markdown` kept; non-Markdown keeps
 * its extension), with the containing folder as the disambiguating subtitle.
 * No content-classified leafKind is known for a bare path, so the icon
 * resolves from the path alone.
 */
export function toPickerCandidateForPath(
  path: string,
  views?: ViewRegistryLike,
): PickerCandidate {
  return candidate({
    path,
    title: basenameWithoutMd(path),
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
    leading:
      resolveIconName(
        parts.views?.getIconForPath(parts.path, parts.leafKind),
      ) ?? "file-text",
    highlights: parts.highlights,
  };
}
