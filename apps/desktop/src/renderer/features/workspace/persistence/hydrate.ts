import { isObjectRecord } from "@workspace/utils";
import { migrateToV5 } from "./migrateToV5";
import { retireAssetsView } from "./retireAssetsView";
import {
  DEFAULT_SIDEDOCK_WIDTH,
  WORKSPACE_SNAPSHOT_VERSION,
  type SerializedWorkspaceNode,
  type WorkspaceSnapshotV5,
} from "./schema";
import { validateWorkspaceSnapshot } from "./validate";

/** Outer envelope written to the Rust `WorkspaceDb` snapshot row. The v5
 *  layout rides in the opaque `root` slot so every field (main, docks, active,
 *  openFolders) survives the round trip. */
export interface WorkspaceDbSnapshotPayload {
  version: 1;
  tabs: {
    version: typeof WORKSPACE_SNAPSHOT_VERSION;
    tabs: unknown[];
    root: WorkspaceSnapshotV5;
  };
}

export function toWorkspaceDbPayload(
  snapshot: WorkspaceSnapshotV5,
): WorkspaceDbSnapshotPayload {
  return {
    version: 1,
    tabs: {
      version: WORKSPACE_SNAPSHOT_VERSION,
      tabs: [],
      root: snapshot,
    },
  };
}

/** Extracts the layout snapshot from a raw Rust `WorkspaceDb` payload. Legacy
 *  v3/v4 envelopes come back whole so `migrateToV5` can read outer
 *  `treeExpandedFolders`. */
export function readWorkspaceSnapshotPayload(raw: unknown): unknown {
  if (!isObjectRecord(raw)) return raw;
  const tabs = raw.tabs;
  if (!isObjectRecord(tabs)) return raw;
  if (tabs.version === WORKSPACE_SNAPSHOT_VERSION && tabs.root !== undefined) {
    return tabs.root;
  }
  if (tabs.version === 3 || tabs.version === 4) return raw;
  return raw;
}

export type WorkspaceHydrationSource =
  | "v5"
  | "migrated-v4"
  | "migrated-v3"
  | "last-known-good"
  | "default";

export interface WorkspaceHydrationResult {
  snapshot: WorkspaceSnapshotV5;
  source: WorkspaceHydrationSource;
  /** Why the primary payload was not used, oldest first. */
  reasons: string[];
}

export interface WorkspaceHydrationOptions {
  vaultPath?: string;
  /** Previous durable record, used when the live payload is unreadable. */
  lastKnownGood?: unknown;
  /** Registry-backed empty layout; replaces the built-in factory when given. */
  createDefault?: () => WorkspaceSnapshotV5;
}

/**
 * Boot-time dimension normalization: v3 pane sizes are fractions in (0, 1]
 * while v5 split dimensions are percents. Rescale fractional dimensions to
 * percents so every boot (legacy or migrated) lays out right.
 */
export function normalizeNodeDimensions(
  node: SerializedWorkspaceNode,
): SerializedWorkspaceNode {
  const dimension =
    node.dimension !== undefined && node.dimension > 0 && node.dimension <= 1
      ? node.dimension * 100
      : node.dimension;
  if (node.type === "tabs") {
    return dimension === node.dimension ? node : { ...node, dimension };
  }
  return {
    ...node,
    ...(dimension !== node.dimension ? { dimension } : {}),
    children: node.children.map((child) => normalizeNodeDimensions(child)),
  };
}

export function normalizeSnapshotDimensions(
  snapshot: WorkspaceSnapshotV5,
): WorkspaceSnapshotV5 {
  return {
    ...snapshot,
    main: normalizeNodeDimensions(snapshot.main),
    left: {
      ...snapshot.left,
      children: snapshot.left.children.map((child) =>
        normalizeNodeDimensions(child),
      ),
    },
    right: {
      ...snapshot.right,
      children: snapshot.right.children.map((child) =>
        normalizeNodeDimensions(child),
      ),
    },
  };
}

type Attempt =
  | {
      ok: true;
      snapshot: WorkspaceSnapshotV5;
      source: "v5" | "migrated-v4" | "migrated-v3";
    }
  | { ok: false; reason: string };

function attempt(candidate: unknown, vaultPath?: string): Attempt {
  const payload = readWorkspaceSnapshotPayload(candidate);
  if (
    isObjectRecord(payload) &&
    payload.version === WORKSPACE_SNAPSHOT_VERSION
  ) {
    const validated = validateWorkspaceSnapshot(payload);
    if (!validated.ok) return validated;
    return {
      ok: true,
      snapshot: retireAssetsView(
        normalizeSnapshotDimensions(validated.snapshot),
      ),
      source: "v5",
    };
  }
  const migrated = migrateToV5(payload, { vaultPath });
  if (!migrated.ok) return migrated;
  const validated = validateWorkspaceSnapshot(migrated.snapshot);
  if (!validated.ok) return validated;
  return {
    ok: true,
    snapshot: retireAssetsView(
      normalizeSnapshotDimensions(validated.snapshot),
    ),
    source: migrated.source,
  };
}

/** Empty layout used when no readable snapshot exists: one empty main pane,
 *  the left dock open and the right dock collapsed, matching dock defaults. */
export function createDefaultWorkspaceSnapshot(): WorkspaceSnapshotV5 {
  return {
    version: WORKSPACE_SNAPSHOT_VERSION,
    main: {
      id: "pane-root",
      type: "tabs",
      currentTab: 0,
      children: [],
    },
    left: {
      id: "sidedock-left",
      type: "split",
      direction: "vertical",
      collapsed: false,
      width: DEFAULT_SIDEDOCK_WIDTH,
      children: [],
    },
    right: {
      id: "sidedock-right",
      type: "split",
      direction: "vertical",
      collapsed: true,
      width: DEFAULT_SIDEDOCK_WIDTH,
      children: [],
    },
    active: null,
  };
}

/** Validates a raw persisted payload, normalizes legacy fraction dimensions
 *  to percents, and returns the layout to hydrate. v5 is validated as-is,
 *  v3/v4 are migrated then validated, and anything unreadable falls back to
 *  the last-known-good record or the default factory. Read-only view. */
export function hydrateWorkspaceSnapshot(
  raw: unknown,
  options: WorkspaceHydrationOptions = {},
): WorkspaceHydrationResult {
  const reasons: string[] = [];
  const primary = attempt(raw, options.vaultPath);
  if (primary.ok) {
    return { snapshot: primary.snapshot, source: primary.source, reasons };
  }
  reasons.push(`rejected persisted layout: ${primary.reason}`);

  if (options.lastKnownGood !== undefined) {
    const recovered = attempt(options.lastKnownGood, options.vaultPath);
    if (recovered.ok) {
      return {
        snapshot: recovered.snapshot,
        source: "last-known-good",
        reasons,
      };
    }
    reasons.push(`rejected last-known-good layout: ${recovered.reason}`);
  }

  const factory = options.createDefault ?? createDefaultWorkspaceSnapshot;
  const fallback = factory();
  const validated = validateWorkspaceSnapshot(fallback);
  if (!validated.ok) {
    reasons.push(`default layout failed validation: ${validated.reason}`);
    return { snapshot: fallback, source: "default", reasons };
  }
  return {
    snapshot: normalizeSnapshotDimensions(validated.snapshot),
    source: "default",
    reasons,
  };
}
