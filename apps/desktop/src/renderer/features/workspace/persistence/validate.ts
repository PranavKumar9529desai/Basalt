import { isObjectRecord } from "@workspace/utils";
import {
  WORKSPACE_SNAPSHOT_VERSION,
  type SerializedSidedock,
  type SerializedWorkspaceLeaf,
  type SerializedWorkspaceNode,
  type SerializedWorkspaceTabs,
  type WorkspaceSnapshotV4,
  type WorkspaceVaultTree,
} from "./schema";

export type SnapshotValidation =
  | { ok: true; snapshot: WorkspaceSnapshotV4 }
  | { ok: false; reason: string };

const MAX_DEPTH = 64;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isDimension(value: unknown): boolean {
  return value === undefined || (isFiniteNumber(value) && value >= 0);
}

function isStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === "string")
  );
}

function validateLeaf(
  value: unknown,
): { ok: true; leaf: SerializedWorkspaceLeaf } | { ok: false; reason: string } {
  if (!isObjectRecord(value))
    return { ok: false, reason: "leaf is not an object" };
  if (typeof value.id !== "string" || value.id.length === 0) {
    return { ok: false, reason: "leaf id is not a non-empty string" };
  }
  if (value.type !== "leaf") {
    return {
      ok: false,
      reason: `leaf ${value.id} has type ${String(value.type)}`,
    };
  }
  if (value.pinned !== undefined && typeof value.pinned !== "boolean") {
    return {
      ok: false,
      reason: `leaf ${value.id} has a non-boolean pinned flag`,
    };
  }
  const state = value.state;
  if (!isObjectRecord(state) || typeof state.type !== "string") {
    return { ok: false, reason: `leaf ${value.id} has no view state type` };
  }
  if (!isObjectRecord(state.state)) {
    return {
      ok: false,
      reason: `leaf ${value.id} has a non-object view state`,
    };
  }
  return { ok: true, leaf: value as SerializedWorkspaceLeaf };
}

function validateTabs(
  value: Record<string, unknown>,
): { ok: true; node: SerializedWorkspaceTabs } | { ok: false; reason: string } {
  if (typeof value.id !== "string" || value.id.length === 0) {
    return { ok: false, reason: "tabs node id is not a non-empty string" };
  }
  if (!isDimension(value.dimension)) {
    return {
      ok: false,
      reason: `tabs node ${value.id} has a non-finite dimension`,
    };
  }
  if (value.stacked !== undefined && typeof value.stacked !== "boolean") {
    return {
      ok: false,
      reason: `tabs node ${value.id} has a non-boolean stacked flag`,
    };
  }
  const currentTab = value.currentTab;
  if (
    typeof currentTab !== "number" ||
    !Number.isInteger(currentTab) ||
    currentTab < 0
  ) {
    return {
      ok: false,
      reason: `tabs node ${value.id} has an invalid currentTab`,
    };
  }
  const children = value.children;
  if (!Array.isArray(children)) {
    return { ok: false, reason: `tabs node ${value.id} has no children array` };
  }
  for (const child of children) {
    const leaf = validateLeaf(child);
    if (!leaf.ok) return leaf;
  }
  const limit = children.length === 0 ? 0 : children.length - 1;
  if (currentTab > limit) {
    return {
      ok: false,
      reason: `tabs node ${value.id} currentTab ${currentTab} exceeds ${limit}`,
    };
  }
  return { ok: true, node: value as SerializedWorkspaceTabs };
}

function validateNode(
  value: unknown,
  depth: number,
  inSidedock = false,
): { ok: true; node: SerializedWorkspaceNode } | { ok: false; reason: string } {
  if (depth > MAX_DEPTH)
    return { ok: false, reason: "layout tree is too deep" };
  if (!isObjectRecord(value))
    return { ok: false, reason: "layout node is not an object" };
  if (value.type === "leaf") {
    return { ok: false, reason: "a leaf cannot be a direct child of a split" };
  }
  if (value.type === "tabs") return validateTabs(value);
  if (value.type !== "split") {
    return {
      ok: false,
      reason: `unknown layout node type ${String(value.type)}`,
    };
  }
  if (typeof value.id !== "string" || value.id.length === 0) {
    return { ok: false, reason: "split node id is not a non-empty string" };
  }
  const direction = value.direction;
  if (direction !== "horizontal" && direction !== "vertical") {
    return {
      ok: false,
      reason: `split node ${value.id} has an invalid direction`,
    };
  }
  if (inSidedock && direction === "horizontal") {
    return { ok: false, reason: `sidedock split ${value.id} is horizontal` };
  }
  if (!isDimension(value.dimension)) {
    return {
      ok: false,
      reason: `split node ${value.id} has a non-finite dimension`,
    };
  }
  const children = value.children;
  if (!Array.isArray(children)) {
    return {
      ok: false,
      reason: `split node ${value.id} has no children array`,
    };
  }
  for (const child of children) {
    const result = validateNode(child, depth + 1, inSidedock);
    if (!result.ok) return result;
  }
  return { ok: true, node: value as SerializedWorkspaceNode };
}

function validateSidedock(
  value: unknown,
  side: "left" | "right",
): { ok: true; dock: SerializedSidedock } | { ok: false; reason: string } {
  if (!isObjectRecord(value)) {
    return { ok: false, reason: `${side} sidedock is not an object` };
  }
  if (typeof value.id !== "string" || value.id.length === 0) {
    return {
      ok: false,
      reason: `${side} sidedock id is not a non-empty string`,
    };
  }
  if (value.type !== "split" || value.direction !== "vertical") {
    return { ok: false, reason: `${side} sidedock is not a vertical split` };
  }
  if (typeof value.collapsed !== "boolean") {
    return {
      ok: false,
      reason: `${side} sidedock has a non-boolean collapsed flag`,
    };
  }
  if (!isFiniteNumber(value.width) || value.width < 0) {
    return { ok: false, reason: `${side} sidedock has a non-finite width` };
  }
  if (!Array.isArray(value.children)) {
    return { ok: false, reason: `${side} sidedock has no children array` };
  }
  for (const child of value.children) {
    const result = validateNode(child, 1, true);
    if (!result.ok) return result;
  }
  return { ok: true, dock: value as SerializedSidedock };
}

function validateVaultTree(
  value: unknown,
): { ok: true; tree: WorkspaceVaultTree } | { ok: false; reason: string } {
  if (!isObjectRecord(value)) {
    return { ok: false, reason: "vaultTree is not an object" };
  }
  if (!isStringArray(value.expandedPaths)) {
    return {
      ok: false,
      reason: "vaultTree.expandedPaths is not a string array",
    };
  }
  if (value.sortOrder !== undefined && typeof value.sortOrder !== "string") {
    return { ok: false, reason: "vaultTree.sortOrder is not a string" };
  }
  return { ok: true, tree: value as WorkspaceVaultTree };
}

/** Collect every node id, returning the first duplicate found (also fills leaf ids). */
function collectNodeIds(
  node: SerializedWorkspaceNode,
  ids: Set<string>,
  leafIds: Set<string>,
): string | null {
  if (ids.has(node.id)) return node.id;
  ids.add(node.id);
  if (node.type === "tabs") {
    for (const leaf of node.children) {
      leafIds.add(leaf.id);
      if (ids.has(leaf.id)) return leaf.id;
      ids.add(leaf.id);
    }
    return null;
  }
  for (const child of node.children) {
    const duplicate = collectNodeIds(child, ids, leafIds);
    if (duplicate) return duplicate;
  }
  return null;
}

/** Structural validation for a persisted v4 snapshot. Never throws: a bad
 *  shape returns a reason so the caller can fall back to recovery. */
export function validateWorkspaceSnapshot(value: unknown): SnapshotValidation {
  try {
    if (!isObjectRecord(value)) {
      return { ok: false, reason: "snapshot is not an object" };
    }
    if (value.version !== WORKSPACE_SNAPSHOT_VERSION) {
      return {
        ok: false,
        reason: `unknown snapshot version ${String(value.version)}`,
      };
    }
    const main = validateNode(value.main, 0);
    if (!main.ok) return main;
    const left = validateSidedock(value.left, "left");
    if (!left.ok) return left;
    const right = validateSidedock(value.right, "right");
    if (!right.ok) return right;
    if (value.active !== null && typeof value.active !== "string") {
      return { ok: false, reason: "active is neither a string nor null" };
    }
    if (value.vaultTree !== undefined) {
      const tree = validateVaultTree(value.vaultTree);
      if (!tree.ok) return tree;
    }
    const snapshot = value as WorkspaceSnapshotV4;
    const ids = new Set<string>();
    const leafIds = new Set<string>();
    let duplicate: string | null = null;
    for (const dock of [snapshot.left, snapshot.right]) {
      if (ids.has(dock.id)) duplicate = dock.id;
      else ids.add(dock.id);
    }
    if (!duplicate) duplicate = collectNodeIds(snapshot.main, ids, leafIds);
    if (!duplicate) {
      for (const child of [...snapshot.left.children, ...snapshot.right.children]) {
        duplicate = collectNodeIds(child, ids, leafIds);
        if (duplicate) break;
      }
    }
    if (duplicate) {
      return { ok: false, reason: `duplicate id ${duplicate} in snapshot` };
    }
    if (snapshot.active !== null && !leafIds.has(snapshot.active)) {
      return {
        ok: false,
        reason: `active leaf ${snapshot.active} does not exist in snapshot`,
      };
    }
    return { ok: true, snapshot };
  } catch (error) {
    return {
      ok: false,
      reason:
        error instanceof Error ? error.message : "snapshot validation threw",
    };
  }
}

export function isWorkspaceSnapshotV4(
  value: unknown,
): value is WorkspaceSnapshotV4 {
  return validateWorkspaceSnapshot(value).ok;
}
