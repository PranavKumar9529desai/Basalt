import { openUrl, type EndpointTables } from "@workspace/platform";
import type { ViewServices } from "@workspace/app-api";
import type { LeafMode } from "@workspace/utils";

export function openLinkedNote(
  linkName: string,
  services: Pick<
    ViewServices,
    | "findLinkTarget"
    | "openNote"
    | "revealFolder"
    | "createNoteFromQuery"
    | "showNotice"
  >,
  setStatus: (status: string | null) => void,
  sourcePath?: string,
  options?: { mode?: LeafMode; subpath?: string },
): void {
  const target = services.findLinkTarget(linkName, sourcePath);
  if (target) {
    if (target.type === "folder") services.revealFolder(target.path);
    else
      services.openNote(target.path, {
        mode: options?.mode,
        subpath: options?.subpath,
      });
    return;
  }
  // Unresolved target: create the note through the same helper Outgoing Links
  // uses, then open it in edit mode at the requested leaf/subpath. The tree
  // refresh inside the helper rebuilds unresolved embed fallbacks.
  const create = services.createNoteFromQuery;
  if (!create) {
    setStatus(`Could not find linked note or folder: "${linkName}"`);
    return;
  }
  void create(linkName, {
    sourcePath,
    subpath: options?.subpath,
    mode: options?.mode,
    notice: (message) => {
      if (services.showNotice) services.showNotice(message);
      else setStatus(message);
    },
  });
}

/** Open an external http(s) link in the system browser through the host
 *  (`host_open_url`) — never `window.open` inside the app shell. */
export function openExternalUrl(url: string, endpoints: EndpointTables): void {
  void openUrl(endpoints, url);
}

/**
 * Locate a mention on its line. Scanner columns are measured against the last
 * saved bytes, so they are taken only while the text there still equals the
 * mention; otherwise the first textual match wins. `null` means the mention is
 * gone — refuse the edit rather than corrupt the line.
 */
export function resolveMentionRange(
  line: string,
  matchText: string,
  startColumn?: number,
  endColumn?: number,
): [number, number] | null {
  if (
    typeof startColumn === "number" &&
    typeof endColumn === "number" &&
    startColumn <= endColumn &&
    endColumn <= line.length &&
    line.slice(startColumn, endColumn) === matchText
  ) {
    return [startColumn, endColumn];
  }
  const at = line.indexOf(matchText);
  return at < 0 ? null : [at, at + matchText.length];
}
