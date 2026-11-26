import { normalizePath } from "@workspace/ui";

const BASALT_NOTE_URI_PREFIX = "basalt://note/";

/** The canonical Basalt URI for a vault-relative note path. */
export function basaltUri(path: string): string {
  const relative = normalizePath(path);
  return `${BASALT_NOTE_URI_PREFIX}${relative
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/")}`;
}
