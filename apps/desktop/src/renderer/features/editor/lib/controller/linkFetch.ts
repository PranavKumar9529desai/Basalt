import { openUrl } from "@workspace/platform";
import type { ViewServices } from "@workspace/views";
import type { LeafMode } from "@workspace/utils";

export function openLinkedNote(
  linkName: string,
  services: Pick<ViewServices, "findLinkTarget" | "openNote" | "revealFolder">,
  setStatus: (status: string | null) => void,
  options?: { mode?: LeafMode; subpath?: string },
): void {
  const target = services.findLinkTarget(linkName);
  if (!target) {
    setStatus(`Could not find linked note or folder: "${linkName}"`);
    return;
  }
  if (target.type === "folder") services.revealFolder(target.path);
  else
    services.openNote(target.path, {
      mode: options?.mode,
      subpath: options?.subpath,
    });
}

/** Open an external http(s) link in the system browser through the host
 *  (`host_open_url`) — never `window.open` inside the app shell. */
export function openExternalUrl(url: string): void {
  void openUrl(url);
}
