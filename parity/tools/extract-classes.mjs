/**
 * Quantify the class-name gap between the reference and us.
 *
 *   node parity/tools/extract-classes.mjs
 *
 * Reads : the recovered reference bundle, our editor + ui sources
 * Writes: parity/classes.md, parity/computed/classes.json
 *
 * The reference's stylesheet is written against class names its parser emits.
 * Every one of those names that we never emit is a rule that cannot apply to us
 * — that, not the CSS, is what makes their stylesheet look unusable.
 */

import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const REF_JS =
  process.env.OBSIDIAN_JS ??
  "/home/pranav/Projects/obsidian-bundle-recovered/recovered/modules/entry.js";
const OUR_ROOTS = [
  path.join(root, "packages/editor/src"),
  path.join(root, "packages/ui/src"),
];
const OUT_MD = path.join(root, "parity/classes.md");
const OUT_JSON = path.join(root, "parity/computed/classes.json");

const PREFIX =
  /^(cm-|HyperMD-|formatting-|hmd-|is-|mod-|markdown-|callout-|table-|code-|task-|list-|footnote-)/;

/** Class names the reference constructs at runtime. */
function referenceClasses() {
  const src = readFileSync(REF_JS, "utf8");
  const found = new Map();
  for (const m of src.matchAll(/"([a-zA-Z][a-zA-Z0-9_-]{2,60})"/g)) {
    const name = m[1];
    if (!PREFIX.test(name)) continue;
    if (name.includes("${") || name.includes("\\")) continue;
    found.set(name, (found.get(name) ?? 0) + 1);
  }
  return found;
}

/** Class names our own sources mention. */
function ourClasses() {
  const found = new Map();
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const full = path.join(dir, entry);
      const info = statSync(full);
      if (info.isDirectory()) {
        if (/node_modules|dist/.test(full)) continue;
        walk(full);
        continue;
      }
      if (!/\.(?:ts|tsx|css)$/.test(entry)) continue;
      const text = readFileSync(full, "utf8");
      for (const m of text.matchAll(/"([a-zA-Z][a-zA-Z0-9_-]{2,60})"/g)) {
        const name = m[1];
        if (!PREFIX.test(name)) continue;
        found.set(name, (found.get(name) ?? 0) + 1);
      }
    }
  };
  for (const dir of OUR_ROOTS) walk(dir);
  return found;
}

const theirs = referenceClasses();
const ours = ourClasses();

const shared = [...theirs.keys()].filter((n) => ours.has(n)).sort();
const onlyTheirs = [...theirs.entries()]
  .filter(([name]) => !ours.has(name))
  .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
const onlyOurs = [...ours.entries()]
  .filter(([name]) => !theirs.has(name))
  .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

writeFileSync(
  OUT_JSON,
  `${JSON.stringify(
    {
      reference: Object.fromEntries([...theirs.entries()].sort()),
      ours: Object.fromEntries([...ours.entries()].sort()),
      shared,
      onlyReference: onlyTheirs,
      onlyOurs,
    },
    null,
    2,
  )}\n`,
);

const lines = [];
lines.push("# Class-name gap");
lines.push("");
lines.push(
  `${theirs.size} class names appear in the reference bundle; ${ours.size} appear in our sources; **${shared.length} are shared**.`,
);
lines.push("");
lines.push(
  `The ${onlyTheirs.length} names only the reference emits are the reason its stylesheet cannot apply to us: those rules target selectors that never exist in our DOM.`,
);
lines.push("");
lines.push("## Shared (our CSS can rely on these)");
lines.push("");
lines.push(shared.map((n) => `\`${n}\``).join(" · ") || "_none_");
lines.push("");
lines.push("## Reference-only (aliasing candidates)");
lines.push("");
lines.push("| Class | Uses in bundle |");
lines.push("| --- | ---: |");
for (const [name, count] of onlyTheirs.slice(0, 60)) {
  lines.push(`| \`${name}\` | ${count} |`);
}
if (onlyTheirs.length > 60) {
  lines.push(`| … ${onlyTheirs.length - 60} more | |`);
}
lines.push("");
lines.push("## Ours-only (no reference equivalent)");
lines.push("");
lines.push(
  onlyOurs
    .slice(0, 40)
    .map(([n]) => `\`${n}\``)
    .join(" · ") || "_none_",
);
lines.push("");

writeFileSync(OUT_MD, `${lines.join("\n")}\n`);

console.log(
  `classes: reference ${theirs.size} · ours ${ours.size} · shared ${shared.length} · ` +
    `reference-only ${onlyTheirs.length} · ours-only ${onlyOurs.length}`,
);
console.log("  → parity/classes.md");
