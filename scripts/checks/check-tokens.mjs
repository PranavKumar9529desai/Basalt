#!/usr/bin/env node
/**
 * Token contract check.
 *
 * Every `var(--sat-*)` referenced in app, package, and stylesheet sources must
 * exist in the generated globals.css. An undefined custom property silently
 * computes to nothing (colour falls back to inherit, background to transparent),
 * which is invisible in tests and in review — this check makes it a hard failure.
 *
 * Two more contracts are enforced here rather than in a linter, because they are
 * properties of the token graph and only the generator knows the graph:
 *
 * - **No dead tokens.** Every emitted token must be consumed by a source file or
 *   be the alias target of another token (the primitive layer). `layout.surface*`
 *   lived for months with zero references.
 * - **No literal colours in derived layers.** `{semantic,component}.json` may
 *   only reference `{tokens}` or `var()`. A hex there freezes a role at the dark
 *   baseline and no theme override can reach it — the exact defect that made
 *   headings invisible on light themes (ADR-001).
 *
 *   node scripts/checks/check-tokens.mjs
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const GLOBALS = path.join(root, "packages/ui/src/styles/globals.css");
const TOKEN_LAYERS = ["base", "semantic", "component"].map((name) =>
  path.join(root, "packages/theme/tokens", `${name}.json`),
);
const DERIVED_LAYERS = TOKEN_LAYERS.slice(1);
const SOURCE_ROOTS = ["apps", "packages", "plugins", "scripts/platform"];
const EXTENSIONS = new Set([".ts", ".tsx", ".css", ".mjs", ".js", ".astro"]);
const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  "dist-bench",
  "dist-packages",
  "target",
  ".git",
  // Generated docs site output/cache (`apps/docs-web`): Astro writes `.astro`
  // and `dist`; legacy Docusaurus wrote `build`/`.docusaurus`. None of these
  // are Basalt token consumers.
  "build",
  ".docusaurus",
  ".astro",
]);

const globals = readFileSync(GLOBALS, "utf8");
const rootBlock = globals.split("}", 1)[0];
const defined = new Set(
  [...rootBlock.matchAll(/(--sat-[a-z0-9-]+)\s*:/g)].map((m) => m[1]),
);
/** Primitives are only ever consumed by another token, never by a component. */
const aliasTargets = new Set(
  [...rootBlock.matchAll(/var\((--sat-[a-z0-9-]+)\)/g)].map((m) => m[1]),
);

/** Extract `<style>` blocks from an `.astro` file, keeping 1-based line positions. */
function astroStyleLines(text) {
  const lines = text.split("\n");
  const out = Array.from({ length: lines.length }, () => "");
  const stylePattern = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
  for (const match of text.matchAll(stylePattern)) {
    const openEnd = match.index + match[0].indexOf(">") + 1;
    const startLine = text.slice(0, openEnd).split("\n").length - 1;
    match[1].split("\n").forEach((line, offset) => {
      if (startLine + offset < out.length) out[startLine + offset] = line;
    });
  }
  return out;
}

/** @returns {string[]} */
function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...walk(full));
      continue;
    }
    if (EXTENSIONS.has(path.extname(full))) out.push(full);
  }
  return out;
}

const missing = new Map();
const consumed = new Set();
/** Stylesheets must size type through a token or a role class, never a literal. */
const fontSizes = [];
/** Stylesheets must declare font families through --sat-font-* tokens (or inherit). */
const rawFontFamilies = [];
/** Color mixing must use oklch, never srgb (srgb washes out to muddy gray). */
const srgbMixes = [];
for (const sourceRoot of SOURCE_ROOTS) {
  const dir = path.join(root, sourceRoot);
  let files;
  try {
    files = walk(dir);
  } catch {
    continue;
  }
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    // Tokens reach code two ways: `var(--sat-x)` in CSS/Tailwind arbitrary
    // values, and by name through getPropertyValue("--sat-x") for canvas work.
    for (const match of text.matchAll(/var\((--sat-[a-z0-9-]+)/g)) {
      const token = match[1];
      consumed.add(token);
      if (defined.has(token)) continue;
      const rel = path.relative(root, file);
      if (!missing.has(token)) missing.set(token, new Set());
      missing.get(token).add(rel);
    }
    for (const match of text.matchAll(/["'`](--sat-[a-z0-9-]+)["'`]/g)) {
      consumed.add(match[1]);
    }
    // globals.css is generated token *definitions*, not type usages. `.astro`
    // files are checked through their `<style>` blocks, line numbers preserved.
    if (
      (file.endsWith(".css") || file.endsWith(".astro")) &&
      !file.endsWith("styles/globals.css")
    ) {
      const rel = path.relative(root, file);
      const styleLines = file.endsWith(".css")
        ? text.split("\n")
        : astroStyleLines(text);
      styleLines.forEach((line, index) => {
        // A literal inside a var() fallback is a safety net, not a design value.
        if (/font-size:\s*[0-9.]+(?:px|rem)\b/.test(line)) {
          fontSizes.push(`${rel}:${index + 1} — ${line.trim()}`);
        }
        const fontFamilyMatch = /\bfont-family:\s*([^;]+)/.exec(line);
        if (
          fontFamilyMatch &&
          !rel.startsWith("apps/plugins/examples/") &&
          !/^(?:var\(--sat-font-|inherit\b|initial\b|unset\b)/.test(
            fontFamilyMatch[1].trim(),
          )
        ) {
          rawFontFamilies.push(`${rel}:${index + 1} — ${line.trim()}`);
        }
      });
    }
    if (!/\.(test|spec)\.[cm]?[jt]sx?$/.test(file) && !file.endsWith("styles/globals.css")) {
      const rel = path.relative(root, file);
      if (
        rel.startsWith("apps/desktop/src/") ||
        rel.startsWith("packages/ui/src/") ||
        rel.startsWith("packages/editor/src/") ||
        rel.startsWith("apps/docs-web/src/") ||
        rel.startsWith("apps/web/src/")
      ) {
        text.split("\n").forEach((line, index) => {
          if (/color-mix\(in(?:\s+|_)srgb\b/i.test(line)) {
            srgbMixes.push(`${rel}:${index + 1} — ${line.trim()}`);
          }
        });
      }
    }
  }
}

const RETAINED_PUBLIC_TOKENS = new Set(["--sat-motion-swing"]);
const dead = [...defined].filter(
  (token) =>
    !consumed.has(token) &&
    !aliasTargets.has(token) &&
    !RETAINED_PUBLIC_TOKENS.has(token),
);

/** Pure black/white are mix anchors, not theme colours. */
const ALLOWED_LITERAL = /^#(?:000|fff|000000|ffffff)$/i;
const literals = [];
for (const file of DERIVED_LAYERS) {
  const layer = JSON.parse(readFileSync(file, "utf8"));
  const visit = (node, trail) => {
    for (const [key, value] of Object.entries(node)) {
      const here = trail ? `${trail}.${key}` : key;
      if (value && typeof value === "object") {
        visit(value, here);
        continue;
      }
      if (typeof value !== "string") continue;
      if (!/^#[0-9a-f]{3,8}$|^rgba?\(/i.test(value)) continue;
      if (ALLOWED_LITERAL.test(value)) continue;
      literals.push(`${path.basename(file)}: ${here} = ${value}`);
    }
  };
  visit(layer, "");
}

/**
 * References may only point at the same or an earlier layer (ADR-001): a base
 * value cannot depend on a semantic role, and a role cannot be resolved through a
 * component-local alias. Layer-of-token is derived from the files themselves so a
 * new family cannot quietly invert the direction.
 */
const layerIndex = new Map();
TOKEN_LAYERS.forEach((file, index) => {
  const walk = (node, trail) => {
    for (const [key, value] of Object.entries(node)) {
      const here = trail ? `${trail}.${key}` : key;
      if (value && typeof value === "object") walk(value, here);
      else layerIndex.set(here, index);
    }
  };
  walk(JSON.parse(readFileSync(file, "utf8")), "");
});

const layerViolations = [];
TOKEN_LAYERS.forEach((file, index) => {
  const walk = (node, trail) => {
    for (const [key, value] of Object.entries(node)) {
      const here = trail ? `${trail}.${key}` : key;
      if (value && typeof value === "object") {
        walk(value, here);
        continue;
      }
      if (typeof value !== "string") continue;
      for (const match of value.matchAll(/\{([^}]+)\}/g)) {
        const target = layerIndex.get(match[1]);
        if (target === undefined || target <= index) continue;
        layerViolations.push(
          `${path.basename(file)}: ${here} = {${match[1]}} — target is in a later layer`,
        );
      }
    }
  };
  walk(JSON.parse(readFileSync(file, "utf8")), "");
});

let failed = false;

if (fontSizes.length > 0) {
  failed = true;
  console.error(`check-tokens: ${fontSizes.length} literal font-size(s) in a stylesheet:`);
  for (const entry of fontSizes) console.error(`  ${entry}`);
  console.error("\nUse var(--sat-type-*) or a sat-type-* role class (ADR-009).");
}

if (rawFontFamilies.length > 0) {
  failed = true;
  console.error(`check-tokens: ${rawFontFamilies.length} raw font-family declaration(s) in a stylesheet:`);
  for (const entry of rawFontFamilies) console.error(`  ${entry}`);
  console.error("\nUse var(--sat-font-sans|serif|mono|prose) so bundled variable fonts are never bypassed.");
}

if (srgbMixes.length > 0) {
  failed = true;
  console.error(`check-tokens: ${srgbMixes.length} srgb color-mix() call(s) found:`);
  for (const entry of srgbMixes) console.error(`  ${entry}`);
  console.error("\nUse color-mix(in oklch, ...) or a --sat-wash-* token instead of srgb.");
}

if (layerViolations.length > 0) {
  failed = true;
  console.error(`check-tokens: ${layerViolations.length} reference(s) point at a later token layer:`);
  for (const entry of layerViolations) console.error(`  ${entry}`);
  console.error("\nbase -> semantic -> component only (ADR-001).");
}

if (missing.size > 0) {
  failed = true;
  console.error(`check-tokens: ${missing.size} undefined token(s) referenced:`);
  for (const [token, files] of [...missing].sort()) {
    console.error(`  ${token}  ← ${[...files].join(", ")}`);
  }
  console.error("\nDefine them in packages/theme/tokens/{semantic,component}.json and run:");
  console.error("  bun run --cwd packages/theme build.ts");
}

if (literals.length > 0) {
  failed = true;
  console.error(`check-tokens: ${literals.length} literal colour(s) in a derived token layer:`);
  for (const entry of literals) console.error(`  ${entry}`);
  console.error("\nReference a palette/semantic token with {name} instead — a literal");
  console.error("freezes the role and no theme override can reach it (ADR-001).");
}

if (dead.length > 0) {
  failed = true;
  console.error(`check-tokens: ${dead.length} token(s) with no consumer and no alias target:`);
  for (const token of dead.sort()) console.error(`  ${token}`);
  console.error("\nDelete them from tokens/*.json (dead weight) — see ADR-001.");
}

if (failed) process.exit(1);

console.log(
  `check-tokens: ${defined.size} tokens defined, 0 undefined references, ` +
    `0 dead tokens, 0 literal colours in derived layers, layer direction intact`,
);
