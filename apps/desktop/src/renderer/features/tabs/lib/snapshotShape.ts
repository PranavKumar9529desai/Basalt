import { isObjectRecord } from "@workspace/utils";
import type { TabsWorkspaceSnapshot } from "../types";

/**
 * Structural validation for a persisted tab snapshot.
 *
 * `hydrateFromWorkspaceSnapshot` assumes a well-formed tree: it spreads each
 * leaf's `tabGroup`, then calls `sanitizeTabGroup` (`group.tabIds.filter`) and
 * `deserializeNode` (`node.children.map`). A snapshot that merely *has* a
 * `root` — `root: 5`, `{ type: "leaf" }` with no `tabGroup`, a split with no
 * `children` — throws inside hydration. That throw happens in the route
 * loader, so the whole workspace fails to load and the error surface can only
 * reload into the same snapshot: an unrecoverable boot loop.
 *
 * Rejecting a bad shape is cheap and safe — the caller falls back to registry
 * defaults, losing the layout but never the vault.
 */

const MAX_DEPTH = 64;

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

/** `TabGroup` as serialized: ids are strings and the active tab may be null.
 *  v2 snapshots also carry `previewTabId`; v3 does not. */
function isTabGroup(value: unknown): boolean {
  if (!isObjectRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    isStringArray(value.tabIds) &&
    isNullableString(value.activeTabId) &&
    (value.previewTabId === undefined || isNullableString(value.previewTabId))
  );
}

function isLayoutNode(value: unknown, depth: number): boolean {
  if (depth > MAX_DEPTH || !isObjectRecord(value)) return false;
  if (typeof value.id !== "string") return false;
  if (value.type === "leaf") return isTabGroup(value.tabGroup);
  if (value.type !== "split") return false;
  if (value.orientation !== "horizontal" && value.orientation !== "vertical") {
    return false;
  }
  if (!Array.isArray(value.children)) return false;
  return value.children.every((child) => isLayoutNode(child, depth + 1));
}

/** A tab row is usable when hydration can name it. Paths drive view-type
 *  restoration, so they are required; everything else has a default. */
function isSerializedTab(value: unknown): boolean {
  if (!isObjectRecord(value)) return false;
  return typeof value.id === "string" && typeof value.path === "string";
}

/** A dock side as serialized: hydration iterates `tabs` entries and maps
 *  `groups`, expecting `group.tabIds` to be an array. */
function isSerializedDock(value: unknown): boolean {
  if (!isObjectRecord(value)) return false;
  if (!isObjectRecord(value.tabs)) return false;
  if (!Array.isArray(value.groups)) return false;
  return value.groups.every(
    (group) =>
      isObjectRecord(group) &&
      typeof group.id === "string" &&
      isStringArray(group.tabIds),
  );
}

function isSerializedDocks(value: unknown): boolean {
  if (value === undefined) return true;
  if (!isObjectRecord(value)) return false;
  return ["left", "right"].every(
    (side) => value[side] === undefined || isSerializedDock(value[side]),
  );
}

/** V1: legacy flat pane list. Hydration tolerates missing panes but not a
 *  non-array field, so each present field must be an array. */
function isV1Snapshot(snapshot: Record<string, unknown>): boolean {
  const fields = ["panes", "groups", "groupOrder"] as const;
  let sawArray = false;
  for (const field of fields) {
    const value = snapshot[field];
    if (value === undefined) continue;
    if (!Array.isArray(value)) return false;
    sawArray = true;
  }
  return sawArray;
}

export function isRestorableTabSnapshot(
  value: unknown,
): value is TabsWorkspaceSnapshot {
  if (!isObjectRecord(value)) return false;

  // Both versions map `tabs` before branching on shape, so the list must be
  // an array of nameable rows either way.
  if (!Array.isArray(value.tabs) || !value.tabs.every(isSerializedTab)) {
    return false;
  }

  if (value.version === 2 || value.version === 3) {
    return isLayoutNode(value.root, 0) && isSerializedDocks(value.docks);
  }

  if (value.version === 1) return isV1Snapshot(value);

  return false;
}
