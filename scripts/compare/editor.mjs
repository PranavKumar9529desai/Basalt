/**
 * Phase A — editor surface crosswalk: Obsidian 1.14.4 ⇄ Basalt.
 *
 * The token crosswalk answered "what design decisions exist". This answers the
 * question that actually matters: **which editor capabilities exist on each
 * side, and where is the evidence**. One row per capability, anchors on both
 * sides, no counts that can be misread as parity.
 *
 * Evidence sources
 *   Obsidian: `recovered/modules/entry.js` (deobfuscated, real identifiers) and
 *             `recovered/inputs/app-1.14.4.css` (class vocabulary).
 *   Basalt:   `packages/editor/src` and `apps/desktop/src/renderer`.
 *
 * A row with `—` on one side is a *capability gap* claim and must be re-checked
 * with `--probe <id>` before it lands in a document.
 *
 * Usage:
 *   node scripts/compare/editor.mjs              # write data + doc tables
 *   node scripts/compare/editor.mjs --probe table # dump raw hits for one row
 *   node scripts/compare/editor.mjs --check      # exit 1 when the doc is stale
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const RE =
  process.env.OBSIDIAN_RE ?? "/home/pranav/Projects/obsidian-bundle-recovered";
const OBS_JS = path.join(RE, "recovered/modules/entry.js");
const OBS_CSS = path.join(RE, "recovered/inputs/app-1.14.4.css");
const BASALT_ROOTS = [
  path.join(root, "packages/editor/src"),
  path.join(root, "apps/desktop/src/renderer"),
];

const OUT_DIR = path.join(root, "Basalt Improvisations");
const DATA_DIR = path.join(OUT_DIR, "data");
const DOC = path.join(OUT_DIR, "03-editor-core.md");

const MARK_BEGIN = "<!-- generated:begin -->";
const MARK_END = "<!-- generated:end -->";

/* ── sources ───────────────────────────────────────────────────────────── */

function readWithLines(file) {
  const text = readFileSync(file, "utf8");
  const lineStarts = [0];
  for (let i = 0; i < text.length; i += 1)
    if (text[i] === "\n") lineStarts.push(i + 1);
  return {
    file,
    text,
    lineAt(offset) {
      let lo = 0;
      let hi = lineStarts.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (lineStarts[mid] <= offset) lo = mid;
        else hi = mid - 1;
      }
      return lo + 1;
    },
  };
}

const obsidianJs = readWithLines(OBS_JS);
const obsidianCss = readWithLines(OBS_CSS);

/** @type {{ file: string, rel: string, text: string }[]} */
const basaltFiles = [];
function walk(dir) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const info = statSync(full);
    if (info.isDirectory()) {
      if (/node_modules|dist|\.git/.test(full)) continue;
      walk(full);
    } else if (/\.(?:ts|tsx|css)$/.test(entry) && info.size < 512 * 1024) {
      basaltFiles.push({
        file: full,
        rel: path.relative(root, full),
        text: readFileSync(full, "utf8"),
      });
    }
  }
}
for (const dir of BASALT_ROOTS) if (existsSync(dir)) walk(dir);

/* ── capabilities ──────────────────────────────────────────────────────── */

/**
 * Each rule: `obsidian` / `basalt` are lists of `{ re, src }` where src is
 * `js` or `css` for the Obsidian side. First match wins — order rules from the
 * most specific anchor to the most generic.
 */
const FEATURES = [
  {
    id: "live-preview",
    label: "Live preview decoration engine",
    obsidian: [{ src: "js", re: /editorLivePreviewField/ }],
    basalt: [{ file: /^live-preview\.ts$/, line: /export (?:const|function)/ }],
  },
  {
    id: "live-preview-state",
    label: "Per-view live-preview state plugin",
    obsidian: [{ src: "js", re: /livePreviewState\s*=\s*ViewPlugin/ }],
    basalt: [{ file: /^preview-state\.ts$/, line: /export/ }],
  },
  {
    id: "mark-concealment",
    label: "Formatting-mark concealment",
    obsidian: [{ src: "css", re: /\.cm-formatting\b/ }],
    basalt: [{ file: /^mark-hiding\.ts$/, line: /export/ }],
  },
  {
    id: "viewport-gating",
    label: "Viewport-gated decoration building",
    obsidian: [{ src: "js", re: /visibleRanges/ }],
    basalt: [{ line: /visibleRanges/ }],
  },
  {
    id: "table-widget",
    label: "Rendered table block widget",
    obsidian: [{ src: "css", re: /\.cm-table-widget\b/ }],
    basalt: [{ file: /^table-widget\.ts$/, line: /export/ }],
  },
  {
    id: "table-chrome",
    label: "Table chrome: drag handles, add row/col",
    obsidian: [{ src: "css", re: /table-drag-handle/ }],
    basalt: [{ file: /^table-chrome\.ts$/, line: /export/ }],
  },
  {
    id: "table-model",
    label: "Table model: columns/rows/sort/formula",
    obsidian: [{ src: "js", re: /insertTable\b/ }],
    basalt: [
      { file: /^(?:model|columns|rows|sort|formula)\.ts$/, line: /export/ },
    ],
  },
  {
    id: "callout",
    label: "Callout / admonition block",
    obsidian: [{ src: "css", re: /\.callout\b/ }],
    basalt: [{ file: /^callout-widget\.ts$/, line: /export/ }],
  },
  {
    id: "embed",
    label: "Note/asset embed `![[…]]`",
    obsidian: [{ src: "css", re: /\.internal-embed\b/ }],
    basalt: [{ file: /^embeds\.ts$/, line: /export/ }],
  },
  {
    id: "embed-subpath",
    label: "Embed subpath (`#Heading`, `^block`)",
    obsidian: [{ src: "js", re: /subpath|headingRef/ }],
    basalt: [{ file: /^subpath\.ts$/, line: /export/ }],
  },
  {
    id: "mermaid",
    label: "Mermaid diagram rendering",
    obsidian: [{ src: "css", re: /\.mermaid\b/ }],
    basalt: [{ file: /^mermaid-widget\.ts$/, line: /export/ }],
  },
  {
    id: "math",
    label: "LaTeX math rendering",
    obsidian: [{ src: "js", re: /renderMath|mathjax/i }],
    basalt: [{ file: /^math-widget\.ts$/, line: /export/ }],
  },
  {
    id: "footnote",
    label: "Footnotes (syntax + rendering)",
    obsidian: [{ src: "css", re: /footnote/ }],
    basalt: [{ file: /^footnotes\.ts$/, line: /export/ }],
  },
  {
    id: "indent-guides",
    label: "List indentation guides",
    obsidian: [{ src: "css", re: /indentation-guide/ }],
    basalt: [{ file: /indent|guide/, line: /export/ }],
  },
  {
    id: "list-continuation",
    label: "List continuation on Enter",
    obsidian: [{ src: "js", re: /HyperMD-list/ }],
    basalt: [{ file: /^(?:outliner-keymap|lists)\.ts$/, line: /export/ }],
  },
  {
    id: "list-outliner",
    label: "Outliner keymap (indent/outdent/move)",
    obsidian: [{ src: "js", re: /indentList|outdentList|moveLineUp/ }],
    basalt: [{ file: /^outliner-(?:keymap|mutations)\.ts$/, line: /export/ }],
  },
  {
    id: "folding",
    label: "Heading/list folding",
    obsidian: [{ src: "css", re: /\.cm-foldPlaceholder/ }],
    basalt: [{ file: /^fold-(?:state|indicator)\.ts$/, line: /export/ }],
  },
  {
    id: "task-checkbox",
    label: "Task checkbox toggle",
    obsidian: [{ src: "css", re: /task-list-item-checkbox/ }],
    basalt: [{ file: /^task-(?:list|signifiers)\.ts$/, line: /export/ }],
  },
  {
    id: "code-block",
    label: "Code block rendering + decoration",
    obsidian: [{ src: "css", re: /\.HyperMD-codeblock/ }],
    basalt: [{ file: /^code-blocks\.ts$/, line: /export/ }],
  },
  {
    id: "code-copy-button",
    label: "Copy button on code blocks",
    obsidian: [{ src: "js", re: /copy-code-button/ }],
    basalt: [{ file: /^code-toggle-button\.ts$/, line: /export/ }],
  },
  {
    id: "frontmatter-editor",
    label: "Frontmatter / properties editing",
    obsidian: [{ src: "css", re: /\.metadata-container\b/ }],
    basalt: [{ file: /frontmatter-(?:block|widget)\.ts$/, line: /export/ }],
  },
  {
    id: "wikilink",
    label: "Wikilink decoration",
    obsidian: [{ src: "css", re: /\.internal-link\b/ }],
    basalt: [{ file: /^wiki-links\.ts$/, line: /export/ }],
  },
  {
    id: "unresolved-link",
    label: "Unresolved link styling",
    obsidian: [{ src: "css", re: /\.is-unresolved\b/ }],
    basalt: [{ line: /unresolved/i }],
  },
  {
    id: "link-hover",
    label: "Link hover interaction",
    obsidian: [{ src: "css", re: /\.hover-popover|page-preview/ }],
    basalt: [{ file: /^link-hover-plugin\.ts$/, line: /export/ }],
  },
  {
    id: "suggest",
    label: "Autocomplete / suggest popover",
    obsidian: [{ src: "js", re: /EditorSuggest\s*=/ }],
    basalt: [{ file: /^suggestions\.ts$/, line: /export/ }],
  },
  {
    id: "paste-handler",
    label: "Paste handling (cleaner / URL → link)",
    obsidian: [{ src: "js", re: /handlePaste|pasteAs/ }],
    basalt: [{ file: /^paste-(?:extension|cleaner)\.ts$/, line: /export/ }],
  },
  {
    id: "drop-handler",
    label: "Drop handling (files → embeds)",
    obsidian: [{ src: "js", re: /handleDrop|dropEffect/ }],
    basalt: [{ line: /\bdrop\b/, scope: "editor" }],
  },
  {
    id: "reading-mode",
    label: "Reading (rendered) mode",
    obsidian: [{ src: "css", re: /\.markdown-preview-view\b/ }],
    basalt: [{ file: /^render-mode\.ts$/, line: /export/ }],
  },
  {
    id: "source-mode",
    label: "Source mode (raw text, no widgets)",
    obsidian: [{ src: "js", re: /sourceMode|cm6-source/ }],
    basalt: [{ file: /controller\.ts$/, line: /sourceMode/ }],
  },
  {
    id: "outline",
    label: "Heading outline / scroll-to-heading",
    obsidian: [{ src: "js", re: /outlinePane|OutlineView/ }],
    basalt: [
      { file: /^(?:outline|headings|scroll-header)\.ts$/, line: /export/ },
    ],
  },
  {
    id: "html-block",
    label: "Raw HTML block rendering + sanitize",
    obsidian: [{ src: "css", re: /\.cm-html-embed/ }],
    basalt: [{ file: /^html-(?:block|sanitize)\.ts$/, line: /export/ }],
  },
  {
    id: "hr-widget",
    label: "Horizontal rule widget",
    obsidian: [{ src: "css", re: /\.cm-hr\b/ }],
    basalt: [{ file: /^hr-widget\.ts$/, line: /export/ }],
  },
  {
    id: "image-lightbox",
    label: "Image lightbox / zoom",
    obsidian: [{ src: "css", re: /lightbox|image-embed/ }],
    basalt: [{ file: /facets\.ts$/, line: /openImageLightboxFacet/ }],
  },
  {
    id: "block-widget",
    label: "Block widget registry",
    obsidian: [{ src: "css", re: /\.cm-embed-block\b/ }],
    basalt: [{ file: /block-widgets\/registry\.ts$/, line: /export/ }],
  },
  {
    id: "atomic-ranges",
    label: "Atomic ranges (widget cursor skip)",
    obsidian: [{ src: "js", re: /atomicRanges/ }],
    basalt: [{ line: /atomicRanges/ }],
  },
  {
    id: "perf-instrumentation",
    label: "Editor perf instrumentation (watchdog, rebuild stats)",
    obsidian: [{ src: "js", re: /requestMeasure\(\)/ }],
    basalt: [
      { file: /^(?:watchdog|rebuild-stats|layout-probe)\.ts$/, line: /export/ },
    ],
  },
  {
    id: "plugin-hook",
    label: "Third-party block/widget hook",
    obsidian: [{ src: "js", re: /registerMarkdownPostProcessor/ }],
    basalt: [
      { file: /^(?:plugin-runtime|plugin-block-widget)\.ts$/, line: /export/ },
    ],
  },
  {
    id: "key-repeat-coalescing",
    label: "Key-repeat coalescing (hold-key lag control)",
    obsidian: [],
    basalt: [{ file: /^key-repeat\.ts$/, line: /export/ }],
  },
  {
    id: "pair-deletion",
    label: "Paired-delimiter deletion",
    obsidian: [],
    basalt: [{ file: /^markdown-pair-deletion\.ts$/, line: /export/ }],
  },
  {
    id: "spellcheck",
    label: "Spellcheck",
    obsidian: [{ src: "js", re: /spellcheck/ }],
    basalt: [{ line: /spellcheck/i, scope: "editor" }],
  },
];

/** CM6 mechanisms. Presence only — a count across a 7 MB bundle versus a 161-file
 * tree would be an apples-to-oranges number, so none is reported. */
const MECHANISMS = [
  "ViewPlugin.fromClass",
  "Decoration.mark",
  "Decoration.widget",
  "Decoration.replace",
  "Decoration.line",
  "StateField.define",
  "StateEffect.define",
  "syntaxTree(",
  "ensureSyntaxTree",
  "EditorView.updateListener",
  "EditorView.atomicRanges",
  "EditorView.inputHandler",
  "EditorView.domEventHandlers",
  "requestMeasure",
  "RangeSetBuilder",
  "Compartment",
];

/* ── matching ──────────────────────────────────────────────────────────── */

function firstInObsidian(rule) {
  const source = rule.src === "css" ? obsidianCss : obsidianJs;
  const match = rule.re.exec(source.text);
  if (!match) return null;
  const line = source.lineAt(match.index);
  const raw = source.text
    .slice(match.index, match.index + 60)
    .split("\n")[0]
    .trim();
  return {
    anchor: `${rule.src === "css" ? "app.css" : "entry.js"}:${line}`,
    hit: raw,
  };
}

function firstInBasalt(rule) {
  for (const file of basaltFiles) {
    if (rule.scope === "editor" && !file.rel.startsWith("packages/editor/src/"))
      continue;
    const base = path.basename(file.file);
    if (rule.file && !rule.file.test(base) && !rule.file.test(file.rel))
      continue;
    const lines = file.text.split("\n");
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (rule.line && !rule.line.test(line)) continue;
      if (/^\s*(?:import|export type|\}|\/\/)/.test(line) && !rule.line)
        continue;
      const lineNo = i + 1;
      return {
        anchor: `${file.rel}:${lineNo}`,
        hit: line.trim().slice(0, 100),
      };
    }
    if (rule.file && !rule.line) return { anchor: `${file.rel}:1`, hit: "" };
  }
  return null;
}

const probeId = process.argv[process.argv.indexOf("--probe") + 1];

if (process.argv.includes("--probe")) {
  const feature = FEATURES.find((f) => f.id === probeId);
  if (!feature) {
    console.error(`unknown feature "${probeId}"`);
    process.exit(2);
  }
  console.log(`# ${feature.id} — ${feature.label}`);
  for (const rule of feature.obsidian) {
    const found = firstInObsidian(rule);
    console.log(
      `  obsidian/${rule.src} ${rule.re} → ${found ? found.anchor : "no match"}`,
    );
  }
  for (const rule of feature.basalt) {
    const found = firstInBasalt(rule);
    console.log(
      `  basalt ${rule.re} → ${found ? `${found.anchor}  ${found.hit}` : "no match"}`,
    );
  }
  process.exit(0);
}

const rows = FEATURES.map((feature) => {
  const obsidian =
    feature.obsidian.length === 0
      ? null
      : (feature.obsidian.map(firstInObsidian).find(Boolean) ?? null);
  const basalt = feature.basalt.map(firstInBasalt).find(Boolean) ?? null;
  return {
    id: feature.id,
    label: feature.label,
    obsidian,
    basalt,
    status:
      obsidian && basalt
        ? "both"
        : obsidian
          ? "obsidian-only"
          : basalt
            ? "basalt-only"
            : "neither",
  };
});

const mechanismRows = MECHANISMS.map((pattern) => {
  const at = obsidianJs.text.indexOf(pattern);
  const basalt = basaltFiles.filter((f) => f.text.includes(pattern));
  return {
    pattern,
    basaltFiles: basalt.length,
    basaltSample: basalt[0]?.rel ?? null,
    obsidianAnchor: at === -1 ? null : `entry.js:${obsidianJs.lineAt(at)}`,
  };
});

mkdirSync(DATA_DIR, { recursive: true });
writeFileSync(
  path.join(DATA_DIR, "editor-crosswalk.json"),
  `${JSON.stringify({ rows, mechanisms: mechanismRows }, null, 2)}\n`,
);

/* ── markdown ──────────────────────────────────────────────────────────── */

const cell = (entry) => (entry ? `\`${entry.anchor}\`` : "—");
const statusCell = {
  both: "both",
  "obsidian-only": "**obsidian only**",
  "basalt-only": "basalt only",
  neither: "**neither** (probe) ",
};

const featureTable = rows
  .map(
    (r) =>
      `| ${r.label} | ${cell(r.obsidian)} | ${cell(r.basalt)} | ${statusCell[r.status]} |`,
  )
  .join("\n");

const mechanismTable = mechanismRows
  .map(
    (m) =>
      `| \`${m.pattern}\` | ${m.obsidianAnchor ? `\`${m.obsidianAnchor}\`` : "—"} | ${m.basaltFiles === 0 ? "—" : `${m.basaltFiles} file(s)`} |`,
  )
  .join("\n");

const gaps = rows.filter((r) => r.status !== "both");
const gapList = gaps.length
  ? gaps.map((r) => `- **${r.label}** (\`${r.id}\`) — ${r.status}`).join("\n")
  : "- none";

const tables = `${MARK_BEGIN}
## 3. Capability matrix

One row per editor capability. \`—\` means the pattern found no evidence and is a
claim to verify with \`node scripts/compare/editor.mjs --probe <id>\` before it is
trusted.

| Capability | Obsidian | Basalt | Status |
|---|---|---|---|
${featureTable}

Summary: ${rows.length} capabilities probed — ${rows.filter((r) => r.status === "both").length} present on both sides, ${rows.filter((r) => r.status === "obsidian-only").length} Obsidian-only, ${rows.filter((r) => r.status === "basalt-only").length} Basalt-only.

${gapList}

## 4. CodeMirror mechanism presence

Presence, not frequency: a count over a 7 MB single-file bundle and a 161-file
source tree cannot be compared.

| Mechanism | Obsidian | Basalt |
|---|---|---|
${mechanismTable}
${MARK_END}`;

const skeleton = `# Editor core: Obsidian vs Basalt

**Status:** Phase A, first pass — capability inventory only; the per-subsystem
analysis lands in §5 upward.
**Pinned:** Obsidian 1.14.4 (deobfuscated \`entry.js\`, \`app-1.14.4.css\`) against
Basalt \`packages/editor/src\` + \`apps/desktop/src/renderer\`.
**Regenerate:** \`node scripts/compare/editor.mjs\`.

TODO: prose sections 1–2 and 5+.

${tables}
`;

if (!existsSync(DOC)) writeFileSync(DOC, skeleton);
const current = readFileSync(DOC, "utf8");
const begin = current.indexOf(MARK_BEGIN);
const stop = current.indexOf(MARK_END);
if (begin === -1 || stop === -1) {
  writeFileSync(DOC, skeleton);
} else {
  const next = `${current.slice(0, begin)}${tables}${current.slice(stop + MARK_END.length)}`;
  if (next !== current) writeFileSync(DOC, next);
}

console.log(
  `editor: ${rows.length} capabilities · ${rows.filter((r) => r.status === "both").length} both · ` +
    `${rows.filter((r) => r.status === "obsidian-only").length} obsidian-only · ` +
    `${rows.filter((r) => r.status === "basalt-only").length} basalt-only · ` +
    `${rows.filter((r) => r.status === "neither").length} unmatched`,
);

if (process.argv.includes("--check")) {
  const now = readFileSync(DOC, "utf8");
  if (!now.includes(featureTable)) {
    console.error(`stale: ${path.relative(root, DOC)} needs regeneration`);
    process.exit(1);
  }
  console.log("check: editor doc is current");
}
