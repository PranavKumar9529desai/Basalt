/**
 * Resolve the reference stylesheet into concrete token values per mode.
 *
 *   node parity/tools/resolve-css.mjs           → parity/computed/obsidian-tokens.json
 *   node parity/tools/resolve-css.mjs --check   → exit 1 when the reference changed
 */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { cascade, parseText, resolveToken } from "./css-parse.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const REF =
  process.env.OBSIDIAN_CSS ??
  "/home/pranav/Projects/obsidian-bundle-recovered/recovered/inputs/app-1.14.4.css";
const OUT = path.join(root, "parity/computed/obsidian-tokens.json");

/** Selector groups that participate in each mode's cascade. */
const MODES = {
  dark: [":root", ".theme-dark", "body"],
  light: [":root", ".theme-light", "body"],
};

const decls = parseText(readFileSync(REF, "utf8"));
const sha256 = createHash("sha256").update(readFileSync(REF)).digest("hex");

const result = { source: REF, sha256, modes: {} };

for (const [mode, selectors] of Object.entries(MODES)) {
  const map = cascade(decls, selectors);
  const tokens = {};
  for (const token of [...map.keys()].sort()) {
    tokens[token] = resolveToken(token, map);
  }
  result.modes[mode] = tokens;
}

mkdirSync(path.dirname(OUT), { recursive: true });

if (process.argv.includes("--check")) {
  const existing = existsSync(OUT)
    ? JSON.parse(readFileSync(OUT, "utf8"))
    : null;
  if (!existing) {
    console.error("stale: computed/obsidian-tokens.json is missing");
    process.exit(1);
  }
  if (existing.sha256 !== sha256) {
    console.error("stale: reference stylesheet changed — re-run resolve-css");
    process.exit(1);
  }
  console.log(`check: reference tokens current (sha ${sha256.slice(0, 12)})`);
  process.exit(0);
}

writeFileSync(OUT, `${JSON.stringify(result, null, 2)}\n`);

for (const [mode, tokens] of Object.entries(result.modes)) {
  const counts = Object.values(tokens).reduce(
    (acc, t) => ({ ...acc, [t.kind]: (acc[t.kind] ?? 0) + 1 }),
    {},
  );
  console.log(
    `resolve-css ${mode}: ${Object.entries(counts)
      .map(([k, v]) => `${k}=${v}`)
      .join(" ")}`,
  );
}
console.log(`  sha ${sha256.slice(0, 12)} → ${path.relative(root, OUT)}`);
