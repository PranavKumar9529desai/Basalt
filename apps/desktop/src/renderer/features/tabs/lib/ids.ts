import { label } from "@workspace/ui";
import type { TabId } from "../types";

export { label };

/**
 * Opaque, session-unique handle for one open tab: never derived from a path,
 * never parsed. Opens join on `path`; this only keys the `tabs` record and
 * the per-tab caches (ADR-090).
 */
export function newTabId(): TabId {
  return `tab:${crypto.randomUUID()}` as TabId;
}
