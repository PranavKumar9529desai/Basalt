/**
 * Phase A — design-token crosswalk: Obsidian 1.14.4 ⇄ Basalt.
 *
 * Reads two stylesheets, extracts every custom-property declaration with its
 * selector and line, then reports per-family coverage and concept gaps.
 *
 * Everything here is mechanical and re-runnable: no hand-maintained token
 * lists, no inference about intent. Prose analysis lives in
 * `Basalt Improvisations/02-token-crosswalk.md`, which this script regenerates
 * its tables into (the curated sections are preserved between markers).
 *
 * Usage:
 *   node scripts/compare/tokens.mjs            # write JSON + tables
 *   node scripts/compare/tokens.mjs --check    # exit 1 if the doc is stale
 *
 * Env:
 *   OBSIDIAN_CSS  path to the recovered app.css
 */

import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { extractCustomProperties, groupByName } from "./css.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const OBSIDIAN_CSS =
  process.env.OBSIDIAN_CSS ??
  "/home/pranav/Projects/obsidian-bundle-recovered/recovered/inputs/app-1.14.4.css";
const BASALT_CSS = path.join(root, "packages/ui/src/styles/globals.css");

const OUT_DIR = path.join(root, "Basalt Improvisations");
const DATA_DIR = path.join(OUT_DIR, "data");
const DOC = path.join(OUT_DIR, "02-token-crosswalk.md");

/** Vendored third-party CSS folded into Obsidian's sheet — not Obsidian design. */
const VENDORED_NAME = /^--(?:csstools|xfa|pdf|pdfjs|mathjax|pixi)/i;
const VENDORED_SELECTOR =
  /pdf|csstools|xfa|mathjax|mermaid|pixi|canvas-library/i;

/**
 * Obsidian family → Basalt token matchers. A family with no matcher is a
 * reported gap rather than a silent zero.
 */
const FAMILIES = [
  {
    id: "background",
    obsidian: /^--background-/,
    basalt: [/^--sat-surface-/, /^--sat-editor-background/],
  },
  { id: "text", obsidian: /^--text-/, basalt: [/^--sat-text-/] },
  {
    id: "interactive",
    obsidian: /^--interactive-/,
    basalt: [/^--sat-accent-/, /^--sat-state-/],
  },
  {
    id: "color",
    obsidian: /^--color-/,
    basalt: [/^--sat-palette-/, /^--sat-accent-/],
  },
  { id: "icon", obsidian: /^--icon-/, basalt: [/^--sat-icon-/] },
  {
    id: "font",
    obsidian: /^--font-/,
    basalt: [/^--sat-font-/, /^--sat-type-/],
  },
  { id: "table", obsidian: /^--table-/, basalt: [/^--sat-table-/] },
  { id: "list", obsidian: /^--list-/, basalt: [/^--sat-list-/] },
  { id: "link", obsidian: /^--link-/, basalt: [/^--sat-link-/] },
  { id: "tag", obsidian: /^--tag-/, basalt: [/^--sat-tag-/] },
  { id: "callout", obsidian: /^--callout-/, basalt: [/^--sat-callout-/] },
  {
    id: "code",
    obsidian: /^--code-/,
    basalt: [/^--sat-syntax-/, /^--sat-editor-code-/],
  },
  {
    id: "metadata",
    obsidian: /^--metadata-/,
    basalt: [/^--sat-frontmatter-/, /^--sat-editor-property-/],
  },
  { id: "headings", obsidian: /^--h[1-6]-/, basalt: [/^--sat-editor-h\d-/] },
  { id: "scrollbar", obsidian: /^--scrollbar-/, basalt: [/^--sat-scrollbar-/] },
  { id: "shadow", obsidian: /^--shadow-/, basalt: [/^--sat-shadow-/] },
  { id: "radius", obsidian: /^--radius-/, basalt: [/^--sat-radius-/] },
  {
    id: "spacing",
    obsidian: /^--(?:p-spacing|heading-spacing|line-height|spacing)/,
    basalt: [/^--sat-spacing-/, /^--sat-type-leading-/],
  },
  { id: "motion", obsidian: /^--anim-/, basalt: [/^--sat-motion-/] },
  { id: "tab", obsidian: /^--tab-/, basalt: [/^--sat-chrome-tab-/] },
  {
    id: "nav",
    obsidian: /^--(?:nav|navbar|sidebar)-/,
    basalt: [/^--sat-nav-/],
  },
  { id: "view", obsidian: /^--view-/, basalt: [/^--sat-view-/] },
  { id: "modal", obsidian: /^--modal-/, basalt: [/^--sat-modal-/] },
  {
    id: "dialog",
    obsidian: /^--dialog-/,
    basalt: [/^--sat-modal-/, /^--sat-popover-/],
  },
  { id: "dropdown", obsidian: /^--dropdown-/, basalt: [/^--sat-popover-/] },
  {
    id: "input",
    obsidian: /^--(?:input|textarea)-/,
    basalt: [/^--sat-input-/],
  },
  { id: "button", obsidian: /^--button-/, basalt: [/^--sat-button-/] },
  {
    id: "checkbox",
    obsidian: /^--(?:checkbox|checklist)-/,
    basalt: [/^--sat-task-checkbox-/],
  },
  { id: "toggle", obsidian: /^--toggle-/, basalt: [/^--sat-toggle-/] },
  { id: "slider", obsidian: /^--slider-/, basalt: [/^--sat-slider-/] },
  { id: "pill", obsidian: /^--pill-/, basalt: [/^--sat-pill-/] },
  { id: "embed", obsidian: /^--embed-/, basalt: [/^--sat-embed-/] },
  {
    id: "blockquote",
    obsidian: /^--blockquote-/,
    basalt: [/^--sat-editor-blockquote-/],
  },
  {
    id: "highlight",
    obsidian: /^--(?:text-highlight|highlight)/,
    basalt: [/^--sat-highlight-/],
  },
  { id: "graph", obsidian: /^--graph-/, basalt: [/^--sat-graph-/] },
  {
    id: "canvas",
    obsidian: /^--canvas-/,
    basalt: [/^--sat-canvas-/, /^--sat-excalidraw-/],
  },
  { id: "bases", obsidian: /^--bases-/, basalt: [/^--sat-dql-/] },
  { id: "file", obsidian: /^--file-/, basalt: [/^--sat-file-/] },
  { id: "search", obsidian: /^--search-/, basalt: [/^--sat-search-/] },
  { id: "setting", obsidian: /^--setting-/, basalt: [/^--sat-setting-/] },
  {
    id: "frame",
    obsidian: /^--(?:frame|traffic|inset|raised|content-|page)-/,
    basalt: [/^--sat-chrome-/],
  },
  { id: "split", obsidian: /^--split-/, basalt: [/^--sat-layout-/] },
  { id: "titlebar", obsidian: /^--titlebar-/, basalt: [/^--sat-chrome-/] },
  { id: "ribbon", obsidian: /^--ribbon-/, basalt: [/^--sat-chrome-ribbon-/] },
  {
    id: "divider",
    obsidian: /^--(?:divider|hr)-/,
    basalt: [/^--sat-layout-divider/],
  },
  { id: "footnote", obsidian: /^--footnote-/, basalt: [/^--sat-footnote-/] },
  { id: "tooltip", obsidian: /^--tooltip-/, basalt: [/^--sat-tooltip-/] },
  { id: "menu", obsidian: /^--menu-/, basalt: [/^--sat-menu-/] },
  {
    id: "notice",
    obsidian: /^--(?:notice|message)-/,
    basalt: [/^--sat-notice-/],
  },
  {
    id: "popover",
    obsidian: /^--popover-/,
    basalt: [/^--sat-editor-popover-/],
  },
  { id: "prompt", obsidian: /^--prompt-/, basalt: [/^--sat-command-palette-/] },
  { id: "hotkey", obsidian: /^--hotkey-/, basalt: [/^--sat-hotkey-/] },
  {
    id: "indentation",
    obsidian: /^--indentation-/,
    basalt: [/^--sat-indent-/],
  },
  { id: "swatch", obsidian: /^--swatch-/, basalt: [/^--sat-swatch-/] },
  { id: "radio", obsidian: /^--radio-/, basalt: [/^--sat-radio-/] },
  {
    id: "scrim",
    obsidian: /^--(?:blur|overlay)-/,
    basalt: [/^--sat-overlay-/],
  },
  { id: "zindex", obsidian: /^--layer-/, basalt: [/^--sat-z-/] },
  { id: "safe-area", obsidian: /^--safe-/, basalt: [/^--sat-safe-/] },
  { id: "touch", obsidian: /^--(?:touch|mobile)-/, basalt: [/^--sat-touch-/] },
  { id: "status", obsidian: /^--(?:status|sync)-/, basalt: [/^--sat-status-/] },
  { id: "vault", obsidian: /^--vault-/, basalt: [/^--sat-vault-/] },
  { id: "lightbox", obsidian: /^--lightbox-/, basalt: [/^--sat-lightbox-/] },
  {
    id: "drag",
    obsidian: /^--(?:drag|autoscroll)-/,
    basalt: [/^--sat-drag-ghost-/],
  },
  {
    id: "cursor",
    obsidian: /^--(?:caret|cursor)-/,
    basalt: [/^--sat-editor-caret/],
  },
  { id: "undo", obsidian: /^--undo-/, basalt: [/^--sat-undo-/] },
  {
    id: "inline-title",
    obsidian: /^--inline-title-/,
    basalt: [/^--sat-editor-title-/],
  },
];

/** Tokens too generic to carry meaning when matching concepts by keyword. */
const STOPWORDS = new Set([
  "color",
  "background",
  "text",
  "bg",
  "fg",
  "border",
  "modifier",
  "default",
  "hover",
  "active",
  "normal",
  "primary",
  "secondary",
  "tertiary",
  "muted",
  "faint",
  "light",
  "dark",
  "is",
  "mod",
  "the",
  "of",
  "on",
  "in",
  "width",
  "height",
  "size",
  "radius",
  "shadow",
  "palette",
  "sat",
]);

function sha256(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

function load(file, prefix) {
  const src = readFileSync(file, "utf8");
  const decls = extractCustomProperties(src, { prefix });
  return { file, src, decls, byName: groupByName(decls) };
}

const obsidian = load(OBSIDIAN_CSS, "--");
const basalt = load(BASALT_CSS, "--sat-");

/** Drop vendored-library tokens (pdf.js, MathJax, csstools polyfills). */
const obsidianOwn = [...obsidian.byName.entries()]
  .filter(
    ([name, sites]) =>
      !VENDORED_NAME.test(name) && !VENDORED_SELECTOR.test(sites[0].selector),
  )
  .sort(([a], [b]) => a.localeCompare(b));

const basaltNames = [...basalt.byName.keys()].sort();

function matchersFor(family) {
  return family.basalt;
}

function basaltTokensFor(family) {
  const res = matchersFor(family);
  return basaltNames.filter((n) => res.some((re) => re.test(n)));
}

/** Distinctive keywords of a custom-property name, minus generic filler. */
function keywords(name, familyId = "") {
  const own = familyId.split(/[-\s]/);
  return name
    .replace(/^--sat-/, "")
    .replace(/^--/, "")
    .split("-")
    .filter(
      (t) =>
        t.length > 2 &&
        !STOPWORDS.has(t) &&
        !own.includes(t) &&
        !/^\d+$/.test(t),
    );
}

function overlaps(name, pool, familyId) {
  const kw = keywords(name, familyId);
  if (kw.length === 0) return true;
  return pool.some((token) => {
    const target = keywords(token, familyId);
    return kw.some((k) => target.some((t) => t.includes(k) || k.includes(t)));
  });
}

/** Per-family coverage. */
const families = FAMILIES.map((family) => {
  const obsidianNames = obsidianOwn
    .map(([name]) => name)
    .filter((name) => family.obsidian.test(name));
  const basaltNamesForFamily = basaltTokensFor(family);
  // No Basalt tokens in this family ⇒ no counterpart exists, whatever the
  // keyword heuristic would say about the 283 tokens we do have.
  const gaps =
    basaltNamesForFamily.length === 0
      ? obsidianNames
      : obsidianNames.filter(
          (name) => !overlaps(name, basaltNamesForFamily, family.id),
        );
  return {
    id: family.id,
    obsidian: obsidianNames.length,
    basalt: basaltNamesForFamily.length,
    matched: obsidianNames.length - gaps.length,
    gaps,
  };
}).filter((f) => f.obsidian > 0 || f.basalt > 0);

const claimedByFamilies = new Set(families.flatMap((f) => f.id));
const unclassifiedBasalt = basaltNames.filter(
  (name) => !FAMILIES.some((f) => f.basalt.some((re) => re.test(name))),
);
const unclassifiedObsidian = obsidianOwn
  .map(([name]) => name)
  .filter((name) => !FAMILIES.some((f) => f.obsidian.test(name)));

const inventory = {
  obsidian: {
    file: OBSIDIAN_CSS,
    sha256: sha256(OBSIDIAN_CSS),
    declarations: obsidian.decls.length,
    distinct: obsidian.byName.size,
    own: obsidianOwn.length,
    vendored: obsidian.byName.size - obsidianOwn.length,
  },
  basalt: {
    file: path.relative(root, BASALT_CSS),
    sha256: sha256(BASALT_CSS),
    declarations: basalt.decls.length,
    distinct: basalt.byName.size,
    modeVarying: new Set(
      basalt.decls
        .filter((d) => d.selector === "[data-theme]")
        .map((d) => d.prop),
    ).size,
    perTheme: new Set(
      basalt.decls
        .filter((d) => d.selector.startsWith('[data-theme="'))
        .map((d) => d.prop),
    ).size,
  },
  families: families.length,
};

/** Numeric scales: a design system without them hardcodes magic numbers. */
const SCALES = [
  { id: "spacing / size", obsidian: /^--size-/, basalt: /^--sat-spacing-/ },
  { id: "radius", obsidian: /^--radius-/, basalt: /^--sat-radius-/ },
  { id: "shadow", obsidian: /^--shadow-/, basalt: /^--sat-shadow-/ },
  { id: "motion", obsidian: /^--anim-/, basalt: /^--sat-motion-/ },
  {
    id: "type size",
    obsidian:
      /^--(?:font-text-size|font-preferred-size|font-ui-(?:smaller|small|medium|large))/,
    basalt: /^--sat-type-(?:micro|label|compact|body|title|display)$/,
  },
  {
    id: "line height",
    obsidian: /^--line-height-/,
    basalt: /^--sat-type-leading-/,
  },
  {
    id: "font weight",
    obsidian: /^--font-(?:weight|normal|bold|bold-modifier|semibold|extrabold)/,
    basalt: /^--sat-font-weight-/,
  },
  {
    id: "border width",
    obsidian: /^--border-width/,
    basalt: /^--sat-border-width/,
  },
  { id: "z-index / layer", obsidian: /^--layer-/, basalt: /^--sat-z-/ },
  {
    id: "touch target",
    obsidian: /^--touch-(?:radius|size)/,
    basalt: /^--sat-touch-/,
  },
];

const scaleRows = SCALES.map((scale) => {
  const o = obsidianOwn
    .map(([name]) => name)
    .filter((n) => scale.obsidian.test(n));
  const b = basaltNames.filter((n) => scale.basalt.test(n));
  const state =
    b.length === 0 ? "**absent**" : o.length > b.length ? "partial" : "parity";
  return `| ${scale.id} | ${o.length} | ${b.length} | ${state} | ${
    b
      .slice(0, 6)
      .map((t) => `\`${t}\``)
      .join(" ") || "—"
  } |`;
}).join("\n");

/* ── Theme expressiveness ────────────────────────────────────────────────
 * A theme is only as expressive as the slots it may override. Report what the
 * generated CSS lets a theme author actually change, and what the seeds do.
 */

const THEME_BLOCK = /^\[data-theme="(.+)"\]$/;
/** @type {Map<string, Map<string,string>>} */
const perTheme = new Map();
for (const decl of basalt.decls) {
  const m = THEME_BLOCK.exec(decl.selector);
  if (!m) continue;
  let bucket = perTheme.get(m[1]);
  if (!bucket) {
    bucket = new Map();
    perTheme.set(m[1], bucket);
  }
  bucket.set(decl.prop, decl.value);
}

const theThemes = [...perTheme.keys()].sort();
const slots = perTheme.get(theThemes[0]).size;
const ragged = theThemes.filter((name) => perTheme.get(name).size !== slots);

const THEME_DIR = path.join(root, "packages/theme/themes");
const seedByTheme = new Map();
for (const file of readdirSync(THEME_DIR)) {
  if (!file.endsWith(".json")) continue;
  const json = JSON.parse(readFileSync(path.join(THEME_DIR, file), "utf8"));
  seedByTheme.set(file.slice(0, -5), {
    mode: json.mode,
    hue: json.seed?.hue,
    chroma: json.seed?.chroma,
    overrides:
      json.overrides && typeof json.overrides === "object"
        ? Object.keys(json.overrides).length
        : 0,
  });
}

/** WCAG relative luminance — enough to tell “white” from “not white”. */
function luminance(hex) {
  const raw = hex.replace("#", "");
  const full =
    raw.length === 3
      ? [...raw].map((c) => c + c).join("")
      : raw.length === 8
        ? raw.slice(0, 6)
        : raw;
  if (!/^[0-9a-f]{6}$/i.test(full)) return NaN;
  const [r, g, b] = [0, 2, 4].map(
    (i) => parseInt(full.slice(i, i + 2), 16) / 255,
  );
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

const themeRows = theThemes
  .map((name) => {
    const t = perTheme.get(name);
    const seed = seedByTheme.get(name) ?? {};
    const surface1 = t.get("--sat-surface-1") ?? "";
    const lum = luminance(surface1);
    return {
      name,
      mode: seed.mode ?? "?",
      hue: seed.hue ?? "?",
      chroma: seed.chroma ?? "?",
      overrides: seed.overrides ?? "?",
      surface1,
      lum: Number.isFinite(lum) ? lum.toFixed(4) : "?",
      accent: t.get("--sat-accent-primary") ?? "?",
    };
  })
  .sort((a, b) => a.mode.localeCompare(b.mode) || a.name.localeCompare(b.name));

const lightLums = themeRows
  .filter((r) => r.mode === "light")
  .map((r) => Number(r.lum));
const darkLums = themeRows
  .filter((r) => r.mode === "dark")
  .map((r) => Number(r.lum));
const span = (xs) =>
  xs.length === 0
    ? "—"
    : `${Math.min(...xs).toFixed(4)}–${Math.max(...xs).toFixed(4)}`;

const seedOnly = themeRows.filter((r) => r.overrides === 0).length;

const themeTable = themeRows
  .map(
    (r) =>
      `| \`${r.name}\` | ${r.mode} | ${r.hue} | ${r.chroma} | \`${r.surface1}\` | ${r.lum} | \`${r.accent}\` |`,
  )
  .join("\n");

mkdirSync(DATA_DIR, { recursive: true });

writeFileSync(
  path.join(DATA_DIR, "token-crosswalk.json"),
  `${JSON.stringify({ inventory, families, unclassifiedBasalt, unclassifiedObsidian }, null, 2)}\n`,
);

writeFileSync(
  path.join(DATA_DIR, "obsidian-tokens.json"),
  `${JSON.stringify(
    obsidianOwn.map(([name, sites]) => ({
      name,
      sites: sites.map((s) => ({
        selector: s.selector,
        value: s.value,
        line: s.line,
      })),
    })),
    null,
    2,
  )}\n`,
);

writeFileSync(
  path.join(DATA_DIR, "basalt-tokens.json"),
  `${JSON.stringify(
    basaltNames.map((name) => ({
      name,
      sites: basalt.byName
        .get(name)
        .map((s) => ({ selector: s.selector, value: s.value, line: s.line })),
    })),
    null,
    2,
  )}\n`,
);

/* ── Markdown tables ───────────────────────────────────────────────────── */

const coverageRows = families
  .slice()
  .sort((a, b) => b.obsidian - a.obsidian)
  .map((f) => {
    const pct =
      f.obsidian === 0 ? "—" : `${Math.round((f.matched / f.obsidian) * 100)}%`;
    return `| \`${f.id}\` | ${f.obsidian} | ${f.basalt} | ${f.matched} | ${pct} |`;
  })
  .join("\n");

const gapRows = families
  .filter((f) => f.gaps.length > 0)
  .sort((a, b) => b.gaps.length - a.gaps.length)
  .map(
    (f) =>
      `| \`${f.id}\` | ${f.gaps.length} | ${f.gaps
        .slice(0, 8)
        .map((g) => `\`${g}\``)
        .join(" ")}${f.gaps.length > 8 ? " …" : ""} |`,
  )
  .join("\n");

const MARK_BEGIN = "<!-- generated:begin -->";
const MARK_END = "<!-- generated:end -->";

const tables = `${MARK_BEGIN}
## 3. Inventory

| Side | File | Declarations | Distinct tokens | Notes |
|---|---|---:|---:|---|
| Obsidian 1.14.4 | \`app-1.14.4.css\` | ${inventory.obsidian.declarations} | ${inventory.obsidian.distinct} | ${inventory.obsidian.own} app-owned, ${inventory.obsidian.vendored} vendored (pdf.js / MathJax / csstools) |
| Basalt | \`packages/ui/src/styles/globals.css\` | ${inventory.basalt.declarations} | ${inventory.basalt.distinct} | 3 layers: ${inventory.basalt.distinct - inventory.basalt.modeVarying} structural, ${inventory.basalt.modeVarying} mode-varying, ${inventory.basalt.perTheme} per-theme palette |

Input hashes (provenance): Obsidian \`${inventory.obsidian.sha256.slice(0, 16)}\`, Basalt \`${inventory.basalt.sha256.slice(0, 16)}\`.

Regenerate with \`node scripts/compare/tokens.mjs\`. Raw per-token evidence sits in
\`data/obsidian-tokens.json\` and \`data/basalt-tokens.json\` — every row carries
its selector, value and source line.

## 4. Family coverage

\`matched\` = Obsidian tokens in that family whose distinguishing keyword has any
counterpart in Basalt's matching tokens. It is a coarse filter, not a verdict:
read the gap list before concluding anything.

| Family | Obsidian | Basalt | Matched | Coverage |
|---|---:|---:|---:|---:|
${coverageRows}

## 5. Numeric scales

A design system that lacks a scale has no choice but to hardcode literals at the
component layer. \`absent\` = Basalt exposes no token in that family at all.

| Scale | Obsidian | Basalt | State | Basalt tokens |
|---|---:|---:|---|---|
${scaleRows}

## 6. Concept gaps (Obsidian tokens with no Basalt keyword counterpart)

| Family | Gaps | First tokens |
|---|---:|---|
${gapRows || "| — | 0 | none |"}
## 7. Theme expressiveness

${theThemes.length} themes; ${ragged.length === 0 ? `every theme overrides the same ${slots} tokens` : `RAGGED override counts: ${ragged.join(", ")}`}; ${seedOnly} of ${themeRows.length} themes define nothing but \`{mode, hue, chroma}\` (zero explicit overrides).

Surface-1 luminance spread: light ${span(lightLums)} · dark ${span(darkLums)}.

| Theme | Mode | Seed hue | Seed chroma | \`--sat-surface-1\` | Luminance | \`--sat-accent-primary\` |
|---|---|---:|---:|---|---:|---|
${themeTable}
<!-- generated:end -->`;

/** Replace the generated block in the doc, or create the doc skeleton. */
function upsertDoc() {
  if (!existsSync(DOC)) {
    writeFileSync(
      DOC,
      `# Obsidian → Basalt: design-token crosswalk\n\nTODO: prose sections 1–2 and 8–11.\n\n${tables}\n`,
    );
    return true;
  }
  const current = readFileSync(DOC, "utf8");
  const begin = current.indexOf(MARK_BEGIN);
  const stop = current.indexOf(MARK_END);
  if (begin === -1 || stop === -1) {
    throw new Error(`${DOC} is missing its generated markers`);
  }
  const next = `${current.slice(0, begin)}${tables}${current.slice(stop + MARK_END.length)}`;
  if (next === current) return false;
  writeFileSync(DOC, next);
  return true;
}

const changed = upsertDoc();

const summary = families.reduce(
  (acc, f) => ({
    obsidian: acc.obsidian + f.obsidian,
    gaps: acc.gaps + f.gaps.length,
  }),
  { obsidian: 0, gaps: 0 },
);

console.log(
  `tokens: obsidian ${inventory.obsidian.own} own (${inventory.obsidian.vendored} vendored) · ` +
    `basalt ${inventory.basalt.distinct} · families ${families.length} · ` +
    `unclassified ${unclassifiedObsidian.length} obsidian / ${unclassifiedBasalt.length} basalt · ` +
    `concept gaps ${summary.gaps}`,
);

if (process.argv.includes("--check")) {
  if (changed) {
    console.error(`stale: ${path.relative(root, DOC)} needs regeneration`);
    process.exit(1);
  }
  console.log("check: crosswalk doc is current");
}

if (claimedByFamilies.size === 0) {
  throw new Error("no family matched anything — family table is broken");
}
