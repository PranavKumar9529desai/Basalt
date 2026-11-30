#!/usr/bin/env bun
/**
 * `bun run theme:matrix:check` — verify docs/theme-matrix against the manifest
 * and the source-of-truth theme list, WITHOUT launching the app.
 *
 * Fails on: added / removed theme, missing screenshot file, image content
 * changed (sha256 vs manifest), missing/empty manifest. (Replaces the old
 * `--check`, which only compared added/removed theme ids and couldn't run.)
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { themes } from "@workspace/theme/manifest";

const OUT_DIR = path.resolve(import.meta.dirname, "../../../docs/theme-matrix");
const MANIFEST = path.join(OUT_DIR, "manifest.json");
const EXT = ".png";

function fail(msg: string): never {
  console.error(`theme-matrix:check: ${msg}`);
  process.exit(1);
}

if (!existsSync(MANIFEST)) fail(`missing ${MANIFEST}; run \`bun run theme:matrix\``);
let manifest: { themes?: Record<string, string> };
try {
  manifest = JSON.parse(readFileSync(MANIFEST, "utf8"));
} catch {
  fail("manifest.json is not valid JSON");
}
const baseline = manifest.themes ?? {};
if (Object.keys(baseline).length === 0) fail("manifest has no themes");

const sourceIds = new Set(themes.map((t) => t.id));
const sha256 = (p: string) => createHash("sha256").update(readFileSync(p)).digest("hex");

const added = [...sourceIds].filter((id) => !(id in baseline));
const removed = Object.keys(baseline).filter((id) => !sourceIds.has(id));
const problems: string[] = [];

for (const id of added) problems.push(`+ added theme not in matrix: ${id}`);
for (const id of removed) problems.push(`- removed theme still in matrix: ${id}`);

for (const [id, hash] of Object.entries(baseline)) {
  const img = path.join(OUT_DIR, `${id}${EXT}`);
  if (!existsSync(img)) {
    problems.push(`missing screenshot: ${id}${EXT}`);
    continue;
  }
  if (sha256(img) !== hash) problems.push(`changed image (hash mismatch): ${id}${EXT}`);
}

if (problems.length) {
  console.error(`theme-matrix:check: ${problems.length} problem(s)`);
  for (const p of problems) console.error(`  ${p}`);
  console.error("Run `bun run theme:matrix` and review the new screenshots.");
  process.exit(1);
}
console.log(`theme-matrix:check: ${themes.length} themes match the baseline`);
