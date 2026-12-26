import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { assertDistinct, runGates } from "./gates";
import { deriveOverrides, type Seed } from "./palette";

type Dict = Record<string, unknown>;

const TOKENS_DIR = path.resolve(import.meta.dirname);
const THEME_DIR = path.resolve(TOKENS_DIR, "themes");
const MANIFEST_TS = path.resolve(TOKENS_DIR, "themes/manifest.ts");
const BASELINE_JSON = path.resolve(TOKENS_DIR, "contrast-baseline.json");
const CONTRAST_REPORT = path.resolve(TOKENS_DIR, "contrast-report.md");

const OUTPUT_UI_GLOBALS = path.resolve(
  TOKENS_DIR,
  "../ui/src/styles/globals.css",
);
const OUTPUT_RUST_SURFACES = path.resolve(
  TOKENS_DIR,
  "../../crates/basalt-napi/src/core/theme_surfaces_generated.rs",
);

function kebabify(str: string): string {
  return str
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/\./g, "-")
    .toLowerCase();
}

function flatten(obj: Dict, prefix = ""): Dict {
  const out: Dict = {};
  for (const [key, value] of Object.entries(obj)) {
    const nextKey = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      Object.assign(out, flatten(value as Dict, nextKey));
    } else {
      out[nextKey] = value;
    }
  }
  return out;
}

function resolveRefs(
  value: unknown,
  lookup: Dict,
  seen = new Set<string>(),
): unknown {
  if (typeof value !== "string") return value;
  return value.replace(/\{([^}]+)\}/g, (_, ref: string) => {
    if (seen.has(ref)) return `{${ref}}`;
    if (lookup[ref] !== undefined) {
      seen.add(ref);
      return asString(resolveRefs(lookup[ref], lookup, seen));
    }
    return `{${ref}}`;
  });
}

function readJson(file: string): Dict {
  return JSON.parse(readFileSync(file, "utf8"));
}

/** Theme/token JSON values must be strings; fail the build loudly otherwise. */
function asString(value: unknown): string {
  if (typeof value === "string") return value;
  throw new Error(
    `Expected string value, got ${typeof value}: ${String(value)}`,
  );
}
function toCssVars(map: Dict): string[] {
  return Object.entries(map).map(
    ([key, val]) => `  --sat-${kebabify(key)}: ${asString(val)};`,
  );
}

/**
 * Token layers the rest of the build needs: `resolved` holds literals (Rust
 * surfaces, gates), `emitted` holds what lands in CSS, and `chain` records pure
 * `{ref}` aliases so gates can mirror the browser's var() resolution.
 */
interface TokenLayers {
  resolved: Dict;
  emitted: Dict;
  chain: Map<string, string>;
}

function buildBaseMap(): TokenLayers {
  const base = readJson(path.join(TOKENS_DIR, "tokens", "base.json"));
  const semantic = readJson(path.join(TOKENS_DIR, "tokens", "semantic.json"));
  const component = readJson(path.join(TOKENS_DIR, "tokens", "component.json"));

  // Stage 1: base
  const baseFlat = flatten(base);
  const resolvedBase: Dict = {};
  for (const [k, v] of Object.entries(baseFlat)) {
    resolvedBase[k] = resolveRefs(v, baseFlat);
  }

  // Stage 2: semantic (may reference base)
  const semFlatRaw = flatten(semantic);
  const resolvedSem: Dict = {};
  for (const [k, v] of Object.entries(semFlatRaw)) {
    resolvedSem[k] = resolveRefs(v, { ...resolvedBase, ...semFlatRaw });
  }

  // Stage 3: component (may reference base+semantic)
  const compFlatRaw = flatten(component);
  const resolvedComp: Dict = {};
  for (const [k, v] of Object.entries(compFlatRaw)) {
    resolvedComp[k] = resolveRefs(v, {
      ...resolvedBase,
      ...resolvedSem,
      ...compFlatRaw,
    });
  }

  const combined = { ...resolvedBase, ...resolvedSem, ...resolvedComp };
  const resolved: Dict = {};
  for (const [k, v] of Object.entries(combined)) {
    resolved[k] = resolveRefs(v, combined);
  }

  return {
    resolved,
    ...emitIndirection({ ...baseFlat, ...semFlatRaw, ...compFlatRaw }),
  };
}

/**
 * Emits `{ref}` as `var(--sat-<target>)` instead of inlining the referenced
 * value. Inlining froze every derived token at the dark baseline: a theme could
 * override `text.primary` while `--sat-editor-heading1` kept the dark hex,
 * which is why 26 themes shipped invisible headings. The alias costs nothing at
 * runtime (one style recalc) and makes an override propagate down the chain.
 */
function emitIndirection(raw: Dict): { emitted: Dict; chain: Map<string, string> } {
  const emitted: Dict = {};
  const chain = new Map<string, string>();
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value !== "string") {
      emitted[key] = value;
      continue;
    }
    emitted[key] = value.replace(
      /\{([^}]+)\}/g,
      (_, ref: string) => `var(--sat-${kebabify(ref)})`,
    );
    const pureRef = /^\{([^}]+)\}$/.exec(value);
    if (pureRef) chain.set(key, pureRef[1]);
  }
  return { emitted, chain };
}


type ThemeMode = "dark" | "light";

type ThemeMeta = {
  id: string;
  label: string;
  mode?: ThemeMode;
  description?: string;
};

type ThemeBuild = {
  meta: ThemeMeta;
  overrides: Dict;
  /** Present when the theme is generated; identity lives here, not in the output. */
  seed?: Seed;
};

function loadThemes(baseMap: Dict): ThemeBuild[] {
  const files = readdirSync(THEME_DIR)
    .filter((f) => f.endsWith(".json"))
    .sort();
  return files.map((file) => {
    const full = path.join(THEME_DIR, file);
    const raw = readJson(full);
    const rawMode = raw.mode === undefined ? undefined : asString(raw.mode);
    if (rawMode !== undefined && rawMode !== "dark" && rawMode !== "light") {
      throw new Error(
        `Invalid mode ${JSON.stringify(rawMode)} in ${file}: expected "dark" | "light"`,
      );
    }
    const meta: ThemeMeta = {
      id: asString(raw.id ?? ""),
      label: asString(raw.label ?? ""),
      mode: rawMode,
      description:
        raw.description === undefined ? undefined : asString(raw.description),
    };

    // A theme is a seed, not a palette: the engine owns every colour decision so
    // the ladder, chroma budget and contrast behaviour are identical everywhere.
    // Files still carrying hand-authored overrides are resolved as before.
    if (raw.seed) {
      const seed = raw.seed as Seed;
      return {
        meta,
        seed,
        overrides: deriveOverrides(seed, rawMode === "light" ? "light" : "dark"),
      };
    }

    const overridesFlat = flatten((raw.overrides as Dict) ?? {});
    const resolved: Dict = {};
    for (const [k, v] of Object.entries(overridesFlat)) {
      resolved[k] = resolveRefs(v, { ...baseMap, ...overridesFlat });
    }
    return {
      meta,
      overrides: resolved,
    };
  });
}

function generateCss(emitted: Dict, themes: ThemeBuild[]): string {
  const lines: string[] = [];
  lines.push("/* Generated by packages/theme/build.ts */");
  lines.push(":root {");
  lines.push(...toCssVars(emitted));
  // Alias-derived roles are re-declared on any themed element. A custom
  // property's computed value is substituted where it is DECLARED, so a role
  // declared only on :root freezes to the root palette and a preview card (or a
  // sandboxed frame) carrying data-theme would show the app's colours, not the
  // previewed theme's.
  const aliases = Object.fromEntries(
    Object.entries(emitted).filter(
      ([, value]) => typeof value === "string" && value.startsWith("var(--sat-"),
    ),
  );
  lines.push("  /* shadcn bridge vars */");
  lines.push("  --background: var(--sat-surface-1);");
  lines.push("  --foreground: var(--sat-text-primary);");
  lines.push("  --card: var(--sat-surface-2);");
  lines.push("  --card-foreground: var(--sat-text-primary);");
  lines.push("  --popover: var(--sat-surface-2);");
  lines.push("  --popover-foreground: var(--sat-text-primary);");
  lines.push("  --primary: var(--sat-accent-fill);");
  lines.push("  --primary-foreground: var(--sat-text-inverse);");
  lines.push("  --secondary: var(--sat-surface-3);");
  lines.push("  --secondary-foreground: var(--sat-text-primary);");
  lines.push("  --muted: var(--sat-surface-3);");
  lines.push("  --muted-foreground: var(--sat-text-muted);");
  lines.push("  --accent: var(--sat-editor-popover-active-bg);");
  lines.push("  --accent-foreground: var(--sat-editor-popover-active-text);");
  lines.push("  --destructive: var(--sat-state-danger);");
  lines.push("  --destructive-foreground: var(--sat-text-inverse);");
  lines.push("  --border: var(--sat-layout-border);");
  lines.push("  --input: var(--sat-layout-border);");
  lines.push("  --ring: var(--sat-accent-fill);");
  lines.push("  --radius: var(--sat-radius-md);");
  lines.push("  --sat-control-thumb-bg: #ffffff;");
  lines.push("}");
  // Before the per-theme blocks: on equal specificity the later theme override
  // must win, and a token that is itself an alias would otherwise be reset to
  // the dark palette.
  lines.push("");
  lines.push("[data-theme] {");
  lines.push(...toCssVars(aliases));
  lines.push("}");
  lines.push("");

  for (const theme of themes) {
    if (Object.keys(theme.overrides).length === 0) continue;
    const selector = `[data-theme="${theme.meta.id}"]`;
    lines.push("");
    lines.push(`${selector} {`);
    lines.push(...toCssVars(theme.overrides));
    lines.push("}");
  }

  lines.push(`
/* Single scrollbar system (Obsidian 1.14.4 uses one rule; .basalt-slim-scroll
   markup remains but no longer needs its own styling). */
* {
  scrollbar-width: thin;
  scrollbar-color: var(--sat-layout-divider) transparent;
}

::-webkit-scrollbar {
  width: 0.75rem;
  height: 0.75rem;
}
::-webkit-scrollbar-track {
  background: transparent;
}
::-webkit-scrollbar-thumb {
  border-radius: 9999px;
  background: color-mix(in oklch, var(--sat-layout-divider, #2b2d39) 55%, transparent);
}
::-webkit-scrollbar-thumb:hover {
  background: var(--sat-layout-divider, #2b2d39);
}

/* ── Palette motion (command palette + quick switcher) ─────────────────────── */
/* Opacity only: a palette is typed into within 100ms of opening, and a
   translate/scale entrance moves every row under the caret for that window. */
@keyframes palette-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@keyframes palette-out {
  from {
    opacity: 1;
  }
  to {
    opacity: 0;
  }
}

/* The scrim carries the open/close cue so the palette rows stay still under the caret. */
@keyframes palette-scrim-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@keyframes palette-scrim-out {
  from {
    opacity: 1;
  }
  to {
    opacity: 0;
  }
}

[data-palette][data-open] {
  animation: palette-in var(--sat-motion-fast) var(--sat-motion-ease-smooth) both;
}

[data-palette][data-closed] {
  animation: palette-out var(--sat-motion-fast) var(--sat-motion-ease-smooth) both;
}

.palette-scrim[data-open] {
  animation: palette-scrim-in var(--sat-motion-fast) var(--sat-motion-ease-smooth) both;
}

.palette-scrim[data-closed] {
  animation: palette-scrim-out var(--sat-motion-fast) var(--sat-motion-ease-smooth) both;
}

/* The search modal renders its own DialogContent instead of PaletteShell;
   pin its entrance to opacity for the same reason as the palette — a zooming
   dialog moves every result row while the first keystrokes land. */
[data-search-dialog][data-open],
[data-search-dialog][data-closed] {
  --tw-enter-scale: 1;
  --tw-exit-scale: 1;
}

@media (prefers-reduced-motion: reduce) {
  [data-palette][data-open],
  [data-palette][data-closed],
  .palette-scrim[data-open],
  .palette-scrim[data-closed] {
    animation-duration: 80ms;
  }
}
`);

  return `${lines.join("\n")}\n`;
}

function generateManifest(themes: ThemeBuild[], defaultId: string): string {
  const ids = themes.map((t) => `"${t.meta.id}"`).join(" | ");
  const arr = themes
    .map((t) => {
      const extras = [
        t.seed?.surfaceHue === undefined ? "" : `, surfaceHue: ${t.seed.surfaceHue}`,
        t.seed?.surfaceChroma === undefined ? "" : `, surfaceChroma: ${t.seed.surfaceChroma}`,
        t.seed?.surfaceProfile === undefined ? "" : `, surfaceProfile: "${t.seed.surfaceProfile}"`,
        t.seed?.syntaxWarmth === undefined ? "" : `, syntaxWarmth: ${t.seed.syntaxWarmth}`,
      ].join("");
      return `  { id: "${t.meta.id}", label: "${t.meta.label}", mode: "${
        t.meta.mode ?? "dark"
      }", description: ${JSON.stringify(t.meta.description ?? "")}, seed: { hue: ${
        t.seed?.hue ?? 0
      }, chroma: ${t.seed?.chroma ?? 0}${extras} } },`;
    })
    .join("\n");
  return `// Auto-generated by tokens/build.ts
export type ThemeId = ${ids};
export type ThemeMode = "dark" | "light";
export interface ThemeSeed { hue: number; chroma: number; surfaceHue?: number; surfaceChroma?: number; surfaceProfile?: "default" | "oled"; syntaxWarmth?: number }
export interface ThemeMeta { id: ThemeId; label: string; mode: ThemeMode; description?: string; seed?: ThemeSeed; }
export const themes: ThemeMeta[] = [
${arr}
];
export const defaultThemeId: ThemeId = "${defaultId}";
/** Mode for a theme id; unknown ids fall back to the dark baseline. */
export function themeMode(id: string): ThemeMode {
  return themes.find((t) => t.id === id)?.mode ?? "dark";
}
`;
}
function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  return [r, g, b];
}

function generateRustSurfaces(baseMap: Dict, themes: ThemeBuild[]): string {
  const rootHex = asString(baseMap["surface.1"] ?? "#0d0e12");
  const [rootR, rootG, rootB] = parseHexRgb(rootHex);

  // Sort lexicographically by id so Rust can perform binary_search_by_key
  const sorted = [...themes].sort((a, b) => a.meta.id.localeCompare(b.meta.id));
  const entries = sorted.map((t) => {
    const hex = t.overrides["surface.1"]
      ? asString(t.overrides["surface.1"])
      : rootHex;
    const [r, g, b] = parseHexRgb(hex);
    return `    ("${t.meta.id}", (${r}, ${g}, ${b})),`;
  });

  return `// Auto-generated by packages/theme/build.ts — DO NOT EDIT MANUALLY.
//
// Compile-time surface (window clear) colors for pre-paint splash in the host window.
// Sorted lexicographically by theme id for O(log N) binary search.

pub const ROOT_SURFACE_RGB: (u8, u8, u8) = (${rootR}, ${rootG}, ${rootB});

pub static BUILTIN_THEME_SURFACES: &[(&str, (u8, u8, u8))] = &[
${entries.join("\n")}
];
`;
}


function main() {
  const args = new Set(process.argv.slice(2));
  const { resolved, emitted, chain } = buildBaseMap();
  const themes = loadThemes(resolved);

  // Gates run before anything is written: a palette that breaks a floor must not
  // reach globals.css, so a failed build leaves the checked-in CSS untouched.
  runGates({
    themes,
    layers: { resolved, chain },
    baselinePath: BASELINE_JSON,
    reportPath: CONTRAST_REPORT,
    updateBaseline: args.has("--update-baseline"),
    writeReport: args.has("--report"),
  });

  assertDistinct(themes);

  writeFileSync(OUTPUT_UI_GLOBALS, generateCss(emitted, themes));
  writeFileSync(MANIFEST_TS, generateManifest(themes, "dark"));
  writeFileSync(OUTPUT_RUST_SURFACES, generateRustSurfaces(resolved, themes));
  console.log(
    `Generated globals.css with ${Object.keys(emitted).length} vars and ${themes.length} themes, plus theme_surfaces_generated.rs.`,
  );
}

main();
