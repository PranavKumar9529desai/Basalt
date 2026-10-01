import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

type Dict = Record<string, unknown>;

const TOKENS_DIR = path.resolve(import.meta.dirname);
const THEME_DIR = path.resolve(TOKENS_DIR, "themes");
const MANIFEST_TS = path.resolve(TOKENS_DIR, "themes/manifest.ts");
const OUTPUT_UI_GLOBALS = path.resolve(
  TOKENS_DIR,
  "../ui/src/styles/globals.css",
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

function buildBaseMap(): Dict {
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
  const final: Dict = {};
  for (const [k, v] of Object.entries(combined)) {
    final[k] = resolveRefs(v, combined);
  }

  return final;
}

type ThemeMode = "dark" | "light";

export interface ThemePreviewColors {
  surface1: string;
  surface2: string;
  surface3?: string;
  heading1?: string;
  textPrimary: string;
  textMuted: string;
  accent: string;
  border: string;
  codeBg: string;
  syntaxKeyword: string;
  syntaxVariable: string;
  syntaxFunction: string;
  syntaxString: string;
  syntaxComment: string;
  syntaxOperator: string;
  stateSuccess: string;
}

export interface ThemeMeta {
  id: string;
  label: string;
  mode?: ThemeMode;
  description?: string;
  previewColors?: ThemePreviewColors;
}

type ThemeBuild = {
  meta: ThemeMeta;
  overrides: Dict;
};

function extractPreviewColors(
  resolved: Dict,
  baseMap: Dict,
): ThemePreviewColors {
  const get = (key: string, fallbackKey?: string) =>
    (resolved[key] ||
      (fallbackKey ? resolved[fallbackKey] : undefined) ||
      baseMap[key] ||
      (fallbackKey ? baseMap[fallbackKey] : undefined) ||
      "") as string;

  const sanitize = (val: string, fallback: string) => {
    if (!val || val.includes("var(") || val.startsWith("color-mix")) {
      return fallback;
    }
    return val;
  };

  const textPrimary = get("text.primary", "palette.textPrimary");
  const surface2 = get("surface.2", "palette.surface2");
  const surface3 = get("surface.3", "palette.surface3") || surface2;
  const rawHeading1 = get("editor.heading1");
  const rawBorder = get("layout.border", "border.default");

  return {
    surface1: sanitize(get("surface.1", "palette.surface1"), "#121212"),
    surface2: sanitize(surface2, "#181818"),
    surface3: sanitize(surface3, surface2),
    heading1: sanitize(rawHeading1, textPrimary),
    textPrimary: sanitize(textPrimary, "#f2f4f8"),
    textMuted: sanitize(get("text.muted", "palette.textMuted"), "#8a8f9e"),
    accent: sanitize(get("accent.primary", "palette.accent"), "#ff6a00"),
    border: sanitize(rawBorder, surface3),
    codeBg: sanitize(get("editor.codeBg", "surface.2"), surface2),
    syntaxKeyword: sanitize(get("syntax.keyword", "palette.codeKeyword"), "#ff7315"),
    syntaxVariable: sanitize(get("syntax.variable", "palette.codeVariable"), "#e06c75"),
    syntaxFunction: sanitize(get("syntax.function", "palette.codeFunction"), "#f97316"),
    syntaxString: sanitize(get("syntax.string", "palette.codeString"), "#98c379"),
    syntaxComment: sanitize(get("syntax.comment", "palette.codeComment"), "#5c6370"),
    syntaxOperator: sanitize(get("syntax.operator", "palette.codeOperator"), "#abb2bf"),
    stateSuccess: sanitize(get("state.success", "palette.success"), "#22c55e"),
  };
}

function loadThemes(baseMap: Dict): ThemeBuild[] {
  const files = readdirSync(THEME_DIR)
    .filter((f) => f.endsWith(".json"))
    .sort();
  return files.map((file) => {
    const full = path.join(THEME_DIR, file);
    const raw = readJson(full);
    const overridesFlat = flatten((raw.overrides as Dict) ?? {});
    const resolved: Dict = {};
    for (const [k, v] of Object.entries(overridesFlat)) {
      resolved[k] = resolveRefs(v, { ...baseMap, ...overridesFlat });
    }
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
      previewColors: extractPreviewColors(resolved, baseMap),
    };
    return {
      meta,
      overrides: resolved,
    };
  });
}

function generateCss(baseMap: Dict, themes: ThemeBuild[]): string {
  const lines: string[] = [];
  lines.push("/* Generated by packages/theme/build.ts */");
  lines.push(":root {");
  lines.push(...toCssVars(baseMap));
  lines.push("  /* shadcn bridge vars */");
  lines.push("  --background: var(--sat-surface-1);");
  lines.push("  --foreground: var(--sat-text-primary);");
  lines.push("  --card: var(--sat-surface-2);");
  lines.push("  --card-foreground: var(--sat-text-primary);");
  lines.push("  --popover: var(--sat-surface-2);");
  lines.push("  --popover-foreground: var(--sat-text-primary);");
  lines.push("  --primary: var(--sat-accent-primary);");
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
  lines.push("  --ring: var(--sat-control-focus-ring);");
  lines.push("  --radius: var(--sat-layout-radius-md);");
  lines.push("  /* obsidian bridge vars */");
  lines.push("  --text-normal: var(--sat-text-primary);");
  lines.push("  --text-muted: var(--sat-text-muted);");
  lines.push("  --text-faint: var(--sat-text-muted);");
  lines.push("  --background-primary: var(--sat-surface-1);");
  lines.push("  --background-secondary: var(--sat-surface-2);");
  lines.push("  --background-secondary-alt: var(--sat-surface-3);");
  lines.push("  --background-modifier-border: var(--sat-layout-border);");
  lines.push("  --interactive-accent: var(--sat-accent-primary);");
  lines.push("  --interactive-accent-hover: var(--sat-accent-strong);");
  lines.push("}");

  for (const theme of themes) {
    if (Object.keys(theme.overrides).length === 0) continue;
    const selector = `[data-theme="${theme.meta.id}"]`;
    lines.push("");
    lines.push(`${selector} {`);
    lines.push(...toCssVars(theme.overrides));
    lines.push("}");
  }

  return `${lines.join("\n")}\n`;
}

function generateManifest(themes: ThemeBuild[], defaultId: string): string {
  const ids = themes.map((t) => `"${t.meta.id}"`).join(" | ");
  const arr = themes
    .map(
      (t) =>
        `  { id: "${t.meta.id}", label: "${t.meta.label}", mode: "${
          t.meta.mode ?? "dark"
        }", description: ${JSON.stringify(t.meta.description ?? "")}, previewColors: ${JSON.stringify(t.meta.previewColors)} },`,
    )
    .join("\n");
  return `// Auto-generated by tokens/build.ts
export type ThemeId = ${ids};
export type ThemeMode = "dark" | "light";
export interface ThemePreviewColors {
  surface1: string;
  surface2: string;
  surface3?: string;
  heading1?: string;
  textPrimary: string;
  textMuted: string;
  accent: string;
  border: string;
  codeBg: string;
  syntaxKeyword: string;
  syntaxVariable: string;
  syntaxFunction: string;
  syntaxString: string;
  syntaxComment: string;
  syntaxOperator: string;
  stateSuccess: string;
}
export interface ThemeMeta {
  id: ThemeId;
  label: string;
  mode: ThemeMode;
  description?: string;
  previewColors?: ThemePreviewColors;
}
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

function main() {
  const baseMap = buildBaseMap();
  const themes = loadThemes(baseMap);
  const css = generateCss(baseMap, themes);
  writeFileSync(OUTPUT_UI_GLOBALS, css);
  const manifest = generateManifest(themes, "dark");
  writeFileSync(MANIFEST_TS, manifest);
  console.log(
    `Generated globals.css with ${Object.keys(baseMap).length} vars and ${themes.length} themes.`,
  );
}

main();
