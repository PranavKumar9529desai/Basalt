#!/usr/bin/env node
/**
 * Workspace barrel-surface check (ADR-0139).
 *
 * `features/workspace/index.ts` is the curated public surface of the
 * imperative workspace: the tree classes, the snapshot version, workspace event types and the drag
 * controller, plus their public types.
 * Internal helpers (scroll snapshots, rect math, DOM factories, tree
 * normalizers, …) stay behind deep imports inside the feature.
 *
 * This check parses the barrel's export statements and fails on:
 *   - any exported name outside the allowlist below (a leaked internal),
 *   - any allowlisted name gone missing (the surface shrank silently),
 *   - any star re-export, whose names cannot be allowlisted statically.
 *
 * The predicate is pure over the barrel text so unit tests can feed fixtures
 * without touching repo files.
 *
 *   node scripts/checks/check-workspace-barrel-surface.mjs [--root <dir>]
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_ROOT = path.resolve(import.meta.dirname, "../..");

export const WORKSPACE_BARREL_PATH =
  "apps/desktop/src/renderer/features/workspace/index.ts";

/** Value exports of the curated workspace surface. */
export const WORKSPACE_BARREL_VALUE_EXPORTS = [
  "WorkspaceItem",
  "WorkspaceParent",
  "WorkspaceSplit",
  "WorkspaceRoot",
  "WorkspaceSidedock",
  "WorkspaceTabs",
  "WorkspaceLeaf",
  "WorkspaceRibbon",
  "Workspace",
  "WORKSPACE_SNAPSHOT_VERSION",
  "DragController",
];

/** Public type exports that travel with the values above. */
export const WORKSPACE_BARREL_TYPE_EXPORTS = [
  "SplitDirection",
  "WorkspaceSplitOptions",
  "SidedockSide",
  "WorkspaceSidedockOptions",
  "WorkspacePaneAction",
  "WorkspaceTabsOptions",
  "SetViewStateOptions",
  "WorkspaceLeafOptions",
  "RibbonButtonOptions",
  "RibbonItemIcon",
  "RibbonItemRegistration",
  "WorkspaceRibbonItem",
  "GetLeafOptions",
  "WorkspaceOptions",
  "WorkspacePaneDirection",
  "WorkspacePersistenceLike",
  "WorkspaceSide",
  "WorkspaceViewsLike",
  "WorkspaceActiveLeafPayload",
  "WorkspaceEventMap",
  "WorkspaceEventSink",
  "WorkspaceEventTopic",
  "WorkspaceLayoutChangeKind",
  "WorkspaceTabsChangedPayload",
  "WorkspaceSnapshotV4",
  "WorkspaceVaultTree",
  "DragControllerOptions",
];

export const WORKSPACE_BARREL_ALLOWLIST = new Set([
  ...WORKSPACE_BARREL_VALUE_EXPORTS,
  ...WORKSPACE_BARREL_TYPE_EXPORTS,
]);

const NAMED_EXPORT_FROM =
  /export\s+(?:type\s+)?\{([\s\S]*?)\}\s+from\s+["']([^"']+)["']/g;
const LOCAL_NAMED_EXPORT =
  /export\s+(?:type\s+)?\{([\s\S]*?)\}\s*(?:;|$)/gm;
const DEFAULT_EXPORT = /\bexport\s+default\b/g;
const STAR_EXPORT_FROM = /export\s+\*(?:\s+as\s+(\w+))?\s+from\s+["']([^"']+)["']/g;
const DECLARED_EXPORT =
  /export\s+(?:const|let|var|async\s+function|function|class|enum|abstract\s+class|type|interface)\s+(\w+)/g;

/**
 * Blank comments (newlines preserved) so commented-out exports do not parse.
 * @param {string} source
 * @returns {string}
 */
function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, " "))
    .replace(/\/\/[^\n]*/g, (line) => " ".repeat(line.length));
}

/**
 * Exported names of a barrel source, in source order (aliases resolved to
 * the name consumers see), plus any star re-export specifiers.
 * @param {string} source
 * @returns {{ names: string[], starExports: string[] }}
 */
export function parseBarrelExports(source) {
  const text = stripComments(source);
  const found = [];
  const pushList = (body, index) => {
    for (const part of body.split(",")) {
      const item = part.trim().replace(/^type\s+/, "");
      if (!item) continue;
      const segments = item.split(/\s+as\s+/);
      found.push({ name: segments[segments.length - 1].trim(), index });
    }
  };
  for (const match of text.matchAll(NAMED_EXPORT_FROM)) {
    pushList(match[1], match.index);
  }
  const withoutFrom = text.replace(NAMED_EXPORT_FROM, (m) => " ".repeat(m.length));
  for (const match of withoutFrom.matchAll(LOCAL_NAMED_EXPORT)) {
    pushList(match[1], match.index);
  }
  for (const match of text.matchAll(DECLARED_EXPORT)) {
    found.push({ name: match[1], index: match.index });
  }
  for (const match of text.matchAll(DEFAULT_EXPORT)) {
    found.push({ name: "default", index: match.index });
  }
  found.sort((a, b) => a.index - b.index);
  const starExports = [...text.matchAll(STAR_EXPORT_FROM)].map(
    (match) => match[2],
  );
  return { names: found.map((entry) => entry.name), starExports };
}

/**
 * Allowlist problems for one barrel text (pure; tests pass strings).
 * @param {string} source @param {string} label
 * @returns {string[]}
 */
export function checkBarrelSurface(source, label) {
  const problems = [];
  const { names, starExports } = parseBarrelExports(source);

  for (const specifier of starExports) {
    problems.push(
      `WORKSPACE_BARREL_STAR_EXPORT: ${label} star re-exports "${specifier}"; name the curated exports explicitly`,
    );
  }
  for (const name of names) {
    if (!WORKSPACE_BARREL_ALLOWLIST.has(name)) {
      problems.push(
        `WORKSPACE_BARREL_LEAK: ${label} exports "${name}", which is not in the curated workspace allowlist; keep internal helpers behind deep imports inside features/workspace`,
      );
    }
  }
  const exported = new Set(names);
  for (const name of WORKSPACE_BARREL_ALLOWLIST) {
    if (!exported.has(name)) {
      problems.push(
        `WORKSPACE_BARREL_MISSING: ${label} no longer exports "${name}" from the curated workspace allowlist; restore it or update the allowlist in check-workspace-barrel-surface.mjs deliberately`,
      );
    }
  }
  return problems;
}

/** @param {string} root @returns {string[]} */
export function checkWorkspaceBarrelSurface(root) {
  const source = readFileSync(path.join(root, WORKSPACE_BARREL_PATH), "utf8");
  return checkBarrelSurface(source, WORKSPACE_BARREL_PATH);
}

function main(argv) {
  let root = DEFAULT_ROOT;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] !== "--root") continue;
    const value = argv[i + 1];
    if (value === undefined) {
      console.error("check-workspace-barrel-surface: --root needs a directory");
      return 2;
    }
    root = path.resolve(value);
    i += 1;
  }

  const problems = checkWorkspaceBarrelSurface(root);
  if (problems.length > 0) {
    for (const problem of problems) {
      console.error(`check-workspace-barrel-surface: ${problem}`);
    }
    return 1;
  }
  console.log(
    `check-workspace-barrel-surface: OK (${WORKSPACE_BARREL_ALLOWLIST.size} curated exports, no leaks)`,
  );
  return 0;
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) process.exit(main(process.argv.slice(2)));
