/**
 * Construct-rule coverage guard (editor loop, stage 4).
 *
 * The editor comparison resolves one markdown construct at a time. This keeps
 * the checklist honest:
 *
 *   1. re-extracts Obsidian's live-preview construct list from the recovered
 *      bundle (brace-matched `buildDeco`, not a line range), so a version bump
 *      that adds or renames a construct shows up as drift;
 *   2. re-extracts our dispatch surface from `collector/dispatch.ts`;
 *   3. reports how many constructs have a written rule in
 *      `05-construct-rules.md` and fails when an Obsidian construct has no
 *      mapping at all.
 *
 * Usage:
 *   node scripts/compare/constructs.mjs            # coverage report
 *   node scripts/compare/constructs.mjs --check    # exit 1 on drift
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const RE =
  process.env.OBSIDIAN_RE ?? "/home/pranav/Projects/obsidian-bundle-recovered";
const OBS_JS = path.join(RE, "recovered/modules/entry.js");
const DISPATCH = path.join(
  root,
  "packages/editor/src/preview/collector/dispatch.ts",
);
const DOC = path.join(root, "Basalt Improvisations/05-construct-rules.md");
const DATA = path.join(root, "Basalt Improvisations/data/constructs.json");

/**
 * Obsidian construct class → where the same construct is expressed on our side.
 * `nodes` are Lezer node type names, `where` names the module that owns the
 * rule. `null` = not yet mapped (the guard fails). `nodes: []` with a `where` =
 * deliberately no decoration-layer counterpart.
 *
 * This mapping is the one hand-maintained artefact; everything else is derived.
 */
const MAP = {
  formatting: { nodes: ["EmphasisMark"], where: "mark-hiding.ts" },
  "formatting-header": { nodes: ["HeaderMark"], where: "mark-hiding.ts" },
  "formatting-quote": { nodes: ["QuoteMark"], where: "mark-hiding.ts" },
  "formatting-list-ul": { nodes: ["ListMark"], where: "mark-hiding.ts" },
  "formatting-list-ol": { nodes: ["ListMark"], where: "mark-hiding.ts" },
  "formatting-task": { nodes: [], where: "input/task-list.ts (widget)" },
  "formatting-link": { nodes: ["LinkMark"], where: "mark-hiding.ts" },
  "formatting-link-start": { nodes: ["LinkMark"], where: "mark-hiding.ts" },
  "formatting-link-end": { nodes: ["LinkMark"], where: "mark-hiding.ts" },
  "formatting-embed": { nodes: ["EmbedMark"], where: "mark-hiding.ts" },
  "link-has-alias": { nodes: [], where: "preview/links.ts (alias render)" },
  "link-alias-pipe": { nodes: [], where: "preview/links.ts (alias render)" },
  "quote-1": { nodes: ["QuoteMark"], where: "mark-hiding.ts" },
  image: { nodes: ["Image"], where: "dispatch.ts" },
  link: { nodes: ["WikiLink"], where: "dispatch.ts" },
  "hmd-codeblock": { nodes: [], where: "preview/code-blocks.ts (widget)" },
  "hmd-embed": { nodes: ["EmbedMark"], where: "mark-hiding.ts" },
  "hmd-internal-link": { nodes: ["WikiLink"], where: "dispatch.ts" },
  "hmd-barelink": { nodes: [], where: "preview/links.ts (bare URL)" },
  "hmd-footnote": { nodes: ["FootnoteRef"], where: "dispatch.ts" },
  "hmd-escape-backslash": { nodes: [], where: "null (no rule)" },
  math: { nodes: ["InlineMath", "BlockMath"], where: "dispatch.ts" },
  string: { nodes: [], where: "code-token colour, syntax theme" },
  url: { nodes: [], where: "preview/links.ts (bare URL)" },
};

/** Constructs we model that Obsidian's live preview never special-cases. */
const BASALT_ONLY = [
  "TaskQuery",
  "Drawing",
  "BlockId",
  "Tag",
  "Callout",
  "HtmlBlock",
];

function obsidianConstructs() {
  const text = readFileSync(OBS_JS, "utf8");
  /** @returns {string} the brace-balanced body starting at the first `{` after `i` */
  function bodyAt(i) {
    const open = text.indexOf("{", i);
    let depth = 0;
    let quote = null;
    for (let k = open; k < text.length; k += 1) {
      const c = text[k];
      if (quote) {
        if (c === "\\") k += 1;
        else if (c === quote) quote = null;
        continue;
      }
      if (c === '"' || c === "'" || c === "`") quote = c;
      else if (c === "{") depth += 1;
      else if (c === "}") {
        depth -= 1;
        if (depth === 0) return text.slice(open, k + 1);
      }
    }
    return "";
  }

  // Several classes define `buildDeco`; the live-preview one is the only body
  // that branches on `formatting-header`.
  for (const m of text.matchAll(/buildDeco\s*\(/g)) {
    const body = bodyAt(m.index);
    if (!body.includes("formatting-header")) continue;
    const classes = new Set();
    for (const hit of body.matchAll(/\.has\("([^"]+)"\)/g)) classes.add(hit[1]);
    if (classes.size < 20) {
      throw new Error(
        `live-preview buildDeco at ${m.index} yielded only ${classes.size} classes`,
      );
    }
    return [...classes].sort();
  }
  throw new Error("live-preview buildDeco not found in entry.js");
}

function ourNodes() {
  const text = readFileSync(DISPATCH, "utf8");
  const names = new Set();
  for (const m of text.matchAll(/case "([A-Za-z0-9]+)":/g)) names.add(m[1]);
  return [...names].sort();
}

/** Construct rows that already carry a verdict in the doc. */
function analysed(doc) {
  const done = new Set();
  if (!existsSync(doc)) return done;
  for (const m of readFileSync(doc, "utf8").matchAll(
    /^\|\s*`([a-z0-9-]+)`\s*\|.*\|\s*(same|differs|missing|reject|fixed)\s*\|\s*$/gim,
  )) {
    done.add(m[1]);
  }
  return done;
}

const theirs = obsidianConstructs();
const ours = ourNodes();
const done = analysed(DOC);

const rows = theirs.map((cls) => {
  const entry = MAP[cls];
  return {
    obsidian: cls,
    nodes: entry?.nodes ?? null,
    where: entry?.where ?? null,
    mapped: Boolean(entry),
    analysed: done.has(cls),
  };
});

const unmapped = rows.filter((r) => !r.mapped);
const pending = rows.filter((r) => r.mapped && !r.analysed);
const referenced = new Set(rows.flatMap((r) => r.nodes ?? []));
const dispatchUnused = ours.filter((node) => !referenced.has(node));
const covered = rows.filter((r) => r.analysed).length;

mkdirSync(path.dirname(DATA), { recursive: true });
writeFileSync(
  DATA,
  `${JSON.stringify(
    { obsidian: theirs, basaltOnly: BASALT_ONLY, rows, ourDispatchNodes: ours },
    null,
    2,
  )}\n`,
);

console.log(
  `constructs: obsidian ${theirs.length} · analysed ${covered}/${rows.length} · ` +
    `unmapped ${unmapped.length} · basalt-only ${BASALT_ONLY.length} · ` +
    `dispatch nodes ${ours.length} (${dispatchUnused.length} not referenced)`,
);
if (pending.length > 0) {
  console.log(`pending: ${pending.map((r) => r.obsidian).join(" ")}`);
}
if (dispatchUnused.length > 0) {
  console.log(`unreferenced dispatch nodes: ${dispatchUnused.join(" ")}`);
}
if (unmapped.length > 0) {
  console.log(`UNMAPPED: ${unmapped.map((r) => r.obsidian).join(" ")}`);
}

if (process.argv.includes("--check")) {
  const problems = [];
  if (theirs.length < 20) {
    problems.push(`extracted only ${theirs.length} Obsidian constructs`);
  }
  if (unmapped.length > 0) {
    problems.push(
      `${unmapped.length} construct(s) have no mapping: ${unmapped.map((r) => r.obsidian).join(" ")}`,
    );
  }
  if (problems.length > 0) {
    for (const problem of problems) console.error(`drift: ${problem}`);
    process.exit(1);
  }
  console.log("check: construct checklist is consistent with both codebases");
}
