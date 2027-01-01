#!/usr/bin/env node
/**
 * Brand-mark asset contract: UI brand SVG marks stay pure vector.
 *
 * Raster `<image>` embeds and `data:image/` payloads make brand marks blurry
 * or theme-wrong and bypass the geometry/theme tokens; reject them in any
 * SVG/asset mark under the repository.
 *
 *   node scripts/checks/check-asset-marks.mjs [--root <dir>]
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_ROOT = path.resolve(import.meta.dirname, "../..");
const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  "dist-bench",
  "dist-packages",
  "target",
  ".git",
  ".basalt",
]);
const RASTER_PATTERNS = [
  { name: "<image> element", re: /<image\b/i },
  { name: "data:image/ payload", re: /data:image\//i },
];

function isBrandMarkPath(rel) {
  const lower = rel.toLowerCase();
  if (lower.endsWith(".svg")) return true;
  const segments = lower.split("/");
  if (segments.includes("brand") || segments.includes("branding")) {
    return /\.(?:ts|tsx|js|mjs|cjs|html)$/.test(lower);
  }
  return /basaltmark|basalt-mark/.test(path.basename(lower));
}

function walk(dir, root, out) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = path.join(dir, entry);
    let stats;
    try {
      stats = statSync(full);
    } catch {
      continue;
    }
    if (stats.isDirectory()) walk(full, root, out);
    else {
      const rel = path.relative(root, full).split(path.sep).join("/");
      if (isBrandMarkPath(rel)) out.push({ full, rel });
    }
  }
}

/** List brand-mark assets under a root. */
export function findBrandMarkFiles(root) {
  const files = [];
  walk(root, root, files);
  return files.sort((a, b) => a.rel.localeCompare(b.rel));
}

/** Reject embedded raster images inside brand-mark assets. */
export function checkAssetMarks(root) {
  const problems = [];
  for (const { full, rel } of findBrandMarkFiles(root)) {
    const contents = readFileSync(full, "utf8");
    for (const pattern of RASTER_PATTERNS) {
      if (pattern.re.test(contents)) {
        problems.push(
          `EMBEDDED_RASTER_IN_BRAND_MARK: ${rel} contains ${pattern.name}; brand marks must be vector-only`,
        );
      }
    }
  }
  return problems;
}

function main(argv) {
  let root = DEFAULT_ROOT;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] !== "--root") continue;
    const value = argv[i + 1];
    if (value === undefined) {
      console.error("check-asset-marks: --root needs a directory");
      return 2;
    }
    root = path.resolve(value);
    i += 1;
  }
  const checked = findBrandMarkFiles(root).length;
  const problems = checkAssetMarks(root);
  if (problems.length > 0) {
    for (const problem of problems) {
      console.error(`check-asset-marks: ${problem}`);
    }
    return 1;
  }
  console.log(`check-asset-marks: OK (${checked} brand asset(s) vector-only)`);
  return 0;
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) process.exit(main(process.argv.slice(2)));
