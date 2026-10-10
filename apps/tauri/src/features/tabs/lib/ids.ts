import { label } from "@workspace/ui";
import type { TabId } from "../types";

export { label };

let uniqueId = 0;

/** Monotonic, session-unique numeric suffix (disambiguates clone tab ids). */
export function genId(): number {
  return ++uniqueId;
}

/** Path-derived tab id. STABLE: a moved note's tab keeps this id after
 * `updateTabPaths` repoints it, so leaf caches keyed by id survive moves. */
export function newTabId(path: string): TabId {
  return `tab:${path}` as TabId;
}


