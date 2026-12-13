import { isNotePath } from "@workspace/ui";
import { isFolderUri } from "@workspace/utils";
import { viewRegistry } from "@workspace/views";

/** A persisted markdown tab for a non-document path is re-homed to the view
 * that claims its extension (pre-fix snapshots stored `.png` as markdown). */
export function restoredViewType(path: string, persisted: string): string {
  if (isFolderUri(path)) return "folder";
  if (persisted !== "markdown" || isNotePath(path)) return persisted;
  return viewRegistry.viewTypeForPath(path) ?? persisted;
}
