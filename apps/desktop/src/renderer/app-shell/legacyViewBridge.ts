/**
 * Temporary allowlisted compatibility bridge for legacy React views mounted
 * through the single host-owned React escape root (ADR-0149 / ADR-0151).
 *
 * Deletion target: Stage 4 (absent-module check once all first-party views
 * implement native `BasaltView` and only vendor islands remain).
 *
 * This module owns NO state and is NOT a service locator. It records the
 * explicit deletion ledger of legacy React view types allowed to mount
 * through the bridge while Stages 3–4 migrate them to native `BasaltView`.
 */

export interface LegacyViewLedgerEntry {
  readonly viewType: string;
  readonly target: "native-basalt-view" | "vendor-island" | "dev-only";
  readonly stage: "stage-3" | "stage-4";
}

export const LEGACY_VIEW_DELETION_LEDGER: readonly LegacyViewLedgerEntry[] = [
  { viewType: "editor-lens", target: "dev-only", stage: "stage-4" },
  { viewType: "file-explorer", target: "native-basalt-view", stage: "stage-3" },
  { viewType: "search", target: "native-basalt-view", stage: "stage-3" },
  { viewType: "bookmarks", target: "native-basalt-view", stage: "stage-3" },
  { viewType: "recent-files", target: "native-basalt-view", stage: "stage-3" },
  { viewType: "backlinks", target: "native-basalt-view", stage: "stage-3" },
  { viewType: "outgoing-links", target: "native-basalt-view", stage: "stage-3" },
  { viewType: "tags", target: "native-basalt-view", stage: "stage-3" },
  { viewType: "empty", target: "native-basalt-view", stage: "stage-3" },
  { viewType: "markdown", target: "native-basalt-view", stage: "stage-3" },
  { viewType: "graph", target: "native-basalt-view", stage: "stage-4" },
  { viewType: "canvas", target: "vendor-island", stage: "stage-4" },
  { viewType: "drawing", target: "vendor-island", stage: "stage-4" },
  { viewType: "asset", target: "native-basalt-view", stage: "stage-3" },
  { viewType: "folder", target: "native-basalt-view", stage: "stage-4" },
  { viewType: "base", target: "native-basalt-view", stage: "stage-4" },
  { viewType: "kanban", target: "native-basalt-view", stage: "stage-4" },
  { viewType: "daily-calendar", target: "native-basalt-view", stage: "stage-4" },
  { viewType: "calendar", target: "native-basalt-view", stage: "stage-4" },
] as const;

const ALLOWLIST = new Set<string>(
  LEGACY_VIEW_DELETION_LEDGER.map((entry) => entry.viewType),
);

/**
 * True if `viewType` is explicitly allowlisted to mount via the temporary
 * `LegacyViewBridge` (or is a plugin-contributed view carrying `pluginId`).
 */
export function isAllowlistedLegacyView(
  viewType: string,
  descriptor?: { pluginId?: string } | null,
): boolean {
  if (ALLOWLIST.has(viewType)) return true;
  return typeof descriptor?.pluginId === "string" && descriptor.pluginId.length > 0;
}

export function getLegacyViewAllowlist(): ReadonlySet<string> {
  return ALLOWLIST;
}

export function getLegacyViewDeletionLedger(): readonly LegacyViewLedgerEntry[] {
  return LEGACY_VIEW_DELETION_LEDGER;
}
