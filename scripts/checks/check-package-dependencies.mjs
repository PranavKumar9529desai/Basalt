#!/usr/bin/env node
/**
 * First-party package dependency/export contract gate (Stage 4, ADR-0150/0151).
 *
 * First-party workspace packages stay React-free: no React, React DOM,
 * @ui-sdk/react, legacy views package, React test renderer, or React state
 * libraries in any dependency section. The desktop host may keep React for
 * the quarantined vendor islands and single escape root, but its manifest is
 * still checked for removed legacy/React-adapter dependencies. Package
 * exports may not re-expose removed `/react` entrypoints or the deleted views
 * package.
 *
 *   node scripts/checks/check-package-dependencies.mjs [--root <dir>]
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_ROOT = path.resolve(import.meta.dirname, "../..");

const DEP_SECTIONS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
];

const BANNED_PACKAGE_DEP = /^(?:react|react-dom|@types\/react|@types\/react-dom|@ui-sdk\/react|@testing-library\/react|@base-ui\/|@radix-ui\/|react-day-picker|react-router|react-router-dom|@tanstack\/react-router|@tanstack\/react-virtual|@tanstack\/router-plugin|@fullcalendar\/react|zustand|use-sync-external-store)(?:$|\/)/;

const BANNED_DESKTOP_DEP = /^(?:@ui-sdk\/react|@base-ui\/|@radix-ui\/|react-day-picker|react-router|react-router-dom|@tanstack\/react-router|@tanstack\/react-virtual|@tanstack\/router-plugin|@fullcalendar\/react|zustand|use-sync-external-store)(?:$|\/)/;

const LEGACY_PACKAGE = "@workspace/views";
const REMOVED_REACT_EXPORT = /(?:^|\/)react(?:-entry)?$/;

function readJson(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

function checkDeps(manifest, label, banned, problems) {
  for (const section of DEP_SECTIONS) {
    const deps = manifest[section];
    if (!deps || typeof deps !== "object") continue;
    for (const name of Object.keys(deps)) {
      if (name === LEGACY_PACKAGE || name.startsWith(`${LEGACY_PACKAGE}/`)) {
        problems.push(
          `FORBIDDEN_PACKAGE_DEPENDENCY: ${label} ${section} references removed ${name}`,
        );
        continue;
      }
      if (banned.test(name)) {
        problems.push(
          `FORBIDDEN_PACKAGE_DEPENDENCY: ${label} ${section} must not include "${name}"`,
        );
      }
    }
  }
}

function checkExports(manifest, label, problems) {
  const exportsField = manifest.exports;
  if (!exportsField || typeof exportsField !== "object") return;
  for (const [key, target] of Object.entries(exportsField)) {
    if (REMOVED_REACT_EXPORT.test(key)) {
      problems.push(
        `REMOVED_REACT_EXPORT: ${label} exports "${key}" (React entrypoints were deleted in Stage 4)`,
      );
    }
    const text = JSON.stringify(target);
    if (text.includes("packages/views") || text.includes("../views") || text.includes("@workspace/views")) {
      problems.push(
        `REMOVED_VIEWS_EXPORT: ${label} export "${key}" references the deleted views package`,
      );
    }
  }
}

export function checkPackageDependencies(root) {
  const problems = [];
  const packagesDir = path.join(root, "packages");
  if (existsSync(packagesDir) && statSync(packagesDir).isDirectory()) {
    for (const entry of readdirSync(packagesDir).sort()) {
      const dir = path.join(packagesDir, entry);
      if (!statSync(dir).isDirectory()) continue;
      const manifestPath = path.join(dir, "package.json");
      if (!existsSync(manifestPath)) continue;
      const label = `packages/${entry}/package.json`;
      const manifest = readJson(manifestPath);
      if (manifest.name === LEGACY_PACKAGE) {
        problems.push(
          `LEGACY_PACKAGE_PRESENT: ${label} still declares name ${LEGACY_PACKAGE}`,
        );
      }
      checkDeps(manifest, label, BANNED_PACKAGE_DEP, problems);
      checkExports(manifest, label, problems);
    }
  }
  const desktopManifest = path.join(root, "apps/desktop/package.json");
  if (existsSync(desktopManifest)) {
    const manifest = readJson(desktopManifest);
    checkDeps(manifest, "apps/desktop/package.json", BANNED_DESKTOP_DEP, problems);
    checkExports(manifest, "apps/desktop/package.json", problems);
  }
  const rootManifest = path.join(root, "package.json");
  if (existsSync(rootManifest)) {
    const manifest = readJson(rootManifest);
    checkDeps(manifest, "package.json", BANNED_PACKAGE_DEP, problems);
    checkExports(manifest, "package.json", problems);
  }
  return problems;
}

function main(argv) {
  let root = DEFAULT_ROOT;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] !== "--root") continue;
    const value = argv[i + 1];
    if (value === undefined) {
      console.error("check-package-dependencies: --root needs a directory");
      return 2;
    }
    root = path.resolve(value);
    i += 1;
  }
  const problems = checkPackageDependencies(root);
  if (problems.length > 0) {
    for (const problem of problems) {
      console.error(`check-package-dependencies: ${problem}`);
    }
    return 1;
  }
  console.log("check-package-dependencies: OK (first-party packages are React-free)");
  return 0;
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) process.exit(main(process.argv.slice(2)));
