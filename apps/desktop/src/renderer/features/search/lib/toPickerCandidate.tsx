import type { PickerCandidate } from "@workspace/ui/components/file-picker";
import { stemOf } from "@workspace/ui";
import { dirname } from "@workspace/utils";

import { LeafIcon } from "../components/LeafIcon";
import type { FileResult } from "../types";
import { getDocumentBadge } from "./documentBadge";

/**
 * Project one suggest result into the file picker's declarative row shape.
 * Every row carries the path's `LeafIcon` (honoring `leafKind` first, then
 * the registered view for the path) plus a short badge for non-Markdown
 * formats; `.md` rows keep a clean stem title with no badge.
 */
export function toPickerCandidate(result: FileResult): PickerCandidate {
  const folder = result.folder ?? dirname(result.path);
  const displayName = stemOf(result.path);
  const onPathBasis = result.indicesBasis === "path";

  return {
    id: result.path,
    title: onPathBasis
      ? folder
        ? `${folder}/${displayName}`
        : displayName
      : displayName,
    subtitle: onPathBasis ? undefined : folder,
    badge: getDocumentBadge(result.path) ?? undefined,
    leading: <LeafIcon path={result.path} leafKind={result.leafKind} />,
    highlights: result.indices,
  };
}
