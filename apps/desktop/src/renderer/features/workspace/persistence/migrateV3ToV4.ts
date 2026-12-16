import { isObjectRecord } from "@workspace/utils";
import { canonicalVaultPath } from "./canonicalPath";
import {
  DEFAULT_SIDEDOCK_WIDTH,
  WORKSPACE_SNAPSHOT_VERSION,
  type SerializedSidedock,
  type SerializedWorkspaceLeaf,
  type SerializedWorkspaceNode,
  type SerializedWorkspaceTabs,
  type WorkspaceSnapshotV4,
} from "./schema";

const MAX_DEPTH = 64;

export type V3MigrationResult =
  | { ok: true; snapshot: WorkspaceSnapshotV4 }
  | { ok: false; reason: string };

export interface V3MigrationOptions {
  /** Active vault root, used to relativize absolute legacy paths. */
  vaultPath?: string;
}

interface ExtractedV3 {
  tabs: Record<string, unknown>;
  expandedPaths: string[] | null;
}

interface LegacyTabRow {
  id: string;
  path: string;
  title?: unknown;
  viewType?: unknown;
  viewMode?: unknown;
  isPinned?: unknown;
  createdAt?: unknown;
  history?: unknown;
  historyIndex?: unknown;
  viewState?: unknown;
}

interface LegacyDockTab {
  id: string;
  viewType: string;
  pinned?: unknown;
  state?: unknown;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === "string")
  );
}

function failure(reason: string): { ok: false; reason: string } {
  return { ok: false, reason };
}

function extractV3(value: unknown): ExtractedV3 | null {
  if (!isObjectRecord(value)) return null;
  const expandedPaths = isStringArray(value.treeExpandedFolders)
    ? value.treeExpandedFolders
    : null;
  const nested = value.tabs;
  if (isObjectRecord(nested) && nested.version === 3) {
    return { tabs: nested, expandedPaths };
  }
  if (value.version === 3) return { tabs: value, expandedPaths };
  return null;
}

function indexLegacyTabs(value: unknown): Map<string, LegacyTabRow> {
  const rows = new Map<string, LegacyTabRow>();
  if (!Array.isArray(value)) return rows;
  for (const row of value) {
    if (!isObjectRecord(row)) continue;
    if (typeof row.id !== "string" || typeof row.path !== "string") continue;
    rows.set(row.id, row as unknown as LegacyTabRow);
  }
  return rows;
}

function indexDockTabs(value: unknown): Map<string, LegacyDockTab> {
  const rows = new Map<string, LegacyDockTab>();
  if (!isObjectRecord(value)) return rows;
  for (const [id, row] of Object.entries(value)) {
    if (!isObjectRecord(row)) continue;
    if (typeof row.viewType !== "string") continue;
    rows.set(id, {
      id,
      viewType: row.viewType,
      pinned: row.pinned,
      state: row.state,
    });
  }
  return rows;
}

function normalizeHistory(value: unknown, vaultPath: string): unknown {
  if (!Array.isArray(value)) return value;
  return value.map((entry) => {
    if (!isObjectRecord(entry) || typeof entry.path !== "string") return entry;
    return { ...entry, path: canonicalVaultPath(entry.path, vaultPath) };
  });
}

function normalizeViewState(value: unknown, vaultPath: string): unknown {
  if (!isObjectRecord(value) || typeof value.localRoot !== "string")
    return value;
  return {
    ...value,
    localRoot: canonicalVaultPath(value.localRoot, vaultPath),
  };
}

function tabToLeaf(
  tab: LegacyTabRow,
  vaultPath: string,
): SerializedWorkspaceLeaf {
  const state: Record<string, unknown> = {
    path: canonicalVaultPath(tab.path, vaultPath),
  };
  if (typeof tab.title === "string") state.title = tab.title;
  if (typeof tab.viewMode === "string") state.viewMode = tab.viewMode;
  if (isFiniteNumber(tab.createdAt)) state.createdAt = tab.createdAt;
  if (isFiniteNumber(tab.historyIndex)) state.historyIndex = tab.historyIndex;
  if (tab.history !== undefined) {
    state.history = normalizeHistory(tab.history, vaultPath);
  }
  if (tab.viewState !== undefined) {
    state.viewState = normalizeViewState(tab.viewState, vaultPath);
  }
  return {
    id: tab.id,
    type: "leaf",
    pinned: Boolean(tab.isPinned),
    state: {
      type: typeof tab.viewType === "string" ? tab.viewType : "markdown",
      state,
    },
  };
}

function resolveCurrentTab(
  children: SerializedWorkspaceLeaf[],
  activeTabId: unknown,
): number {
  if (children.length === 0) return 0;
  if (typeof activeTabId === "string") {
    const index = children.findIndex((child) => child.id === activeTabId);
    if (index >= 0) return index;
  }
  return children.length - 1;
}

function optionalDimension(size: unknown): { dimension?: number } {
  return isFiniteNumber(size) && size >= 0 ? { dimension: size } : {};
}

function convertLeaf(
  node: Record<string, unknown>,
  tabs: Map<string, LegacyTabRow>,
  vaultPath: string,
): { ok: true; node: SerializedWorkspaceTabs } | { ok: false; reason: string } {
  if (typeof node.id !== "string" || node.id.length === 0) {
    return failure("v3 leaf pane has no id");
  }
  const group = isObjectRecord(node.tabGroup) ? node.tabGroup : {};
  const tabIds = isStringArray(group.tabIds) ? group.tabIds : [];
  const children: SerializedWorkspaceLeaf[] = [];
  for (const id of tabIds) {
    const tab = tabs.get(id);
    if (tab) children.push(tabToLeaf(tab, vaultPath));
  }
  const tabsNode: SerializedWorkspaceTabs = {
    id: node.id,
    type: "tabs",
    ...optionalDimension(node.size),
    currentTab: resolveCurrentTab(children, group.activeTabId),
    children,
  };
  if (group.isStacked === true) tabsNode.stacked = true;
  return { ok: true, node: tabsNode };
}

function convertNode(
  value: unknown,
  tabs: Map<string, LegacyTabRow>,
  vaultPath: string,
  depth: number,
): { ok: true; node: SerializedWorkspaceNode } | { ok: false; reason: string } {
  if (depth > MAX_DEPTH) return failure("v3 layout tree is too deep");
  if (!isObjectRecord(value)) return failure("v3 layout node is not an object");
  if (value.type === "leaf") return convertLeaf(value, tabs, vaultPath);
  if (value.type !== "split") {
    return failure(`unknown v3 layout node type ${String(value.type)}`);
  }
  if (typeof value.id !== "string" || value.id.length === 0) {
    return failure("v3 split pane has no id");
  }
  const direction = value.orientation;
  if (direction !== "horizontal" && direction !== "vertical") {
    return failure(`v3 split ${value.id} has an invalid orientation`);
  }
  if (!Array.isArray(value.children)) {
    return failure(`v3 split ${value.id} has no children array`);
  }
  const children: SerializedWorkspaceNode[] = [];
  for (const child of value.children) {
    const converted = convertNode(child, tabs, vaultPath, depth + 1);
    if (!converted.ok) return converted;
    children.push(converted.node);
  }
  return {
    ok: true,
    node: {
      id: value.id,
      type: "split",
      direction,
      ...optionalDimension(value.size),
      children,
    },
  };
}

function convertDockGroup(
  value: unknown,
  tabs: Map<string, LegacyDockTab>,
  index: number,
): SerializedWorkspaceTabs | null {
  if (!isObjectRecord(value)) return null;
  const id =
    typeof value.id === "string" && value.id.length > 0
      ? value.id
      : `sidedock-group-${index}`;
  const tabIds = isStringArray(value.tabIds) ? value.tabIds : [];
  const children: SerializedWorkspaceLeaf[] = [];
  for (const tabId of tabIds) {
    const tab = tabs.get(tabId);
    if (!tab) continue;
    children.push({
      id: tab.id,
      type: "leaf",
      pinned: Boolean(tab.pinned),
      state: {
        type: tab.viewType,
        state: isObjectRecord(tab.state) ? tab.state : {},
      },
    });
  }
  if (children.length === 0) return null;
  const node: SerializedWorkspaceTabs = {
    id,
    type: "tabs",
    ...optionalDimension(value.size),
    currentTab: resolveCurrentTab(children, value.activeTabId),
    children,
  };
  return node;
}

function convertSidedock(
  side: "left" | "right",
  value: unknown,
): SerializedSidedock {
  const dock = isObjectRecord(value) ? value : {};
  const collapsed =
    typeof dock.collapsed === "boolean" ? dock.collapsed : side === "right";
  const width =
    isFiniteNumber(dock.width) && dock.width >= 0
      ? dock.width
      : DEFAULT_SIDEDOCK_WIDTH;
  const tabs = indexDockTabs(dock.tabs);
  const groups = Array.isArray(dock.groups) ? dock.groups : [];
  const children: SerializedWorkspaceNode[] = [];
  groups.forEach((group, index) => {
    const node = convertDockGroup(group, tabs, index);
    if (node) children.push(node);
  });
  return {
    id: `sidedock-${side}`,
    type: "split",
    direction: "vertical",
    collapsed,
    width,
    children,
  };
}

function findTabsNode(
  node: SerializedWorkspaceNode,
  id: string,
): SerializedWorkspaceTabs | null {
  if (node.type === "tabs") return node.id === id ? node : null;
  for (const child of node.children) {
    const found = findTabsNode(child, id);
    if (found) return found;
  }
  return null;
}

function selectActive(
  main: SerializedWorkspaceNode,
  activePaneId: unknown,
): string | null {
  if (typeof activePaneId !== "string") return null;
  const pane = findTabsNode(main, activePaneId);
  if (!pane) return null;
  return pane.children[pane.currentTab]?.id ?? null;
}

/** One-way v3 → v4 conversion of a legacy tabs snapshot. The payload may be
 *  the tabs snapshot itself or the outer workspace envelope that contains it. */
export function migrateV3ToV4(
  value: unknown,
  options: V3MigrationOptions = {},
): V3MigrationResult {
  const vaultPath = options.vaultPath ?? "";
  try {
    const source = extractV3(value);
    if (!source) return failure("payload is not a version 3 snapshot");
    const tabs = indexLegacyTabs(source.tabs.tabs);
    const main = convertNode(source.tabs.root, tabs, vaultPath, 0);
    if (!main.ok) return main;
    const docks = isObjectRecord(source.tabs.docks) ? source.tabs.docks : {};
    const snapshot: WorkspaceSnapshotV4 = {
      version: WORKSPACE_SNAPSHOT_VERSION,
      main: main.node,
      left: convertSidedock("left", docks.left),
      right: convertSidedock("right", docks.right),
      active: selectActive(main.node, source.tabs.activePaneId),
    };
    if (source.expandedPaths !== null) {
      snapshot.vaultTree = {
        expandedPaths: source.expandedPaths.map((path) =>
          canonicalVaultPath(path, vaultPath),
        ),
      };
    }
    return { ok: true, snapshot };
  } catch (error) {
    return failure(
      error instanceof Error ? error.message : "v3 migration threw",
    );
  }
}
