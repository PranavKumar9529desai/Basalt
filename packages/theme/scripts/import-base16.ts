import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  convertOmarchyToBasalt,
  rebuildTokens,
  type OmarchyColors,
} from "./import-omarchy.ts";

const BASE_URL =
  "https://raw.githubusercontent.com/tinted-theming/schemes/spec-0.11/base16";
const CACHE_DIR = path.join(os.homedir(), ".cache/basalt/base16");
const THEME_PACKAGE_ROOT = path.resolve(import.meta.dirname, "..");
const BASALT_THEMES_DIR = path.resolve(THEME_PACKAGE_ROOT, "themes");

interface CuratedEntry {
  /** Basalt theme id (must not collide with existing themes/*.json). */
  slug: string;
  /** base16 scheme filename without .yaml. */
  file: string;
  label: string;
  description: string;
}

/** Popular flavors missing from the Omarchy pool; ids avoid existing themes. */
export const CURATED_BASE16: CuratedEntry[] = [
  { slug: "catppuccin-frappe", file: "catppuccin-frappe", label: "Catppuccin Frappé", description: "Catppuccin mid-dark frappé via tinted-theming base16." },
  { slug: "catppuccin-macchiato", file: "catppuccin-macchiato", label: "Catppuccin Macchiato", description: "Catppuccin mid-dark macchiato via tinted-theming base16." },
  { slug: "rose-pine-main", file: "rose-pine", label: "Rosé Pine", description: "Rosé Pine dark main via tinted-theming base16." },
  { slug: "rose-pine-moon", file: "rose-pine-moon", label: "Rosé Pine Moon", description: "Rosé Pine muted moonlit dark via tinted-theming base16." },
  { slug: "tokyo-night-storm", file: "tokyo-night-storm", label: "Tokyo Night Storm", description: "Tokyo Night storm blue-grey dark via tinted-theming base16." },
  { slug: "tokyo-night-moon", file: "tokyo-night-moon", label: "Tokyo Night Moon", description: "Tokyo Night moon blue dark via tinted-theming base16." },
  { slug: "tokyo-night-light", file: "tokyo-night-light", label: "Tokyo Night Light", description: "Tokyo Night light via tinted-theming base16." },
  { slug: "gruvbox-light", file: "gruvbox-light", label: "Gruvbox Light", description: "Gruvbox warm autumnal light via tinted-theming base16." },
  { slug: "gruvbox-dark-hard", file: "gruvbox-dark-hard", label: "Gruvbox Dark Hard", description: "Gruvbox high-contrast hard dark via tinted-theming base16." },
  { slug: "everforest-light", file: "everforest-light-medium", label: "Everforest Light", description: "Everforest comfortable green light via tinted-theming base16." },
  { slug: "ayu-dark", file: "ayu-dark", label: "Ayu Dark", description: "Ayu bright dark via tinted-theming base16." },
  { slug: "ayu-light", file: "ayu-light", label: "Ayu Light", description: "Ayu bright light via tinted-theming base16." },
  { slug: "ayu-mirage", file: "ayu-mirage", label: "Ayu Mirage", description: "Ayu mirage blue-grey dark via tinted-theming base16." },
  { slug: "horizon-dark", file: "horizon-dark", label: "Horizon Dark", description: "Horizon sunset dark via tinted-theming base16." },
  { slug: "horizon-light", file: "horizon-light", label: "Horizon Light", description: "Horizon sunset light via tinted-theming base16." },
  { slug: "material-palenight", file: "material-palenight", label: "Material Palenight", description: "Material palenight violet dark via tinted-theming base16." },
  { slug: "nord-light", file: "nord-light", label: "Nord Light", description: "Nord arctic light via tinted-theming base16." },
  { slug: "one-light", file: "one-light", label: "One Light", description: "Atom One light via tinted-theming base16." },
  { slug: "onedark", file: "onedark", label: "One Dark", description: "Atom OneDark via tinted-theming base16." },
  { slug: "github-light", file: "github", label: "GitHub Light", description: "GitHub Primer light via tinted-theming base16." },
  { slug: "github-dark", file: "github-dark", label: "GitHub Dark", description: "GitHub Primer dark via tinted-theming base16." },
  { slug: "monokai", file: "monokai", label: "Monokai", description: "Monokai classic warm dark via tinted-theming base16." },
  { slug: "tokyodark", file: "tokyodark", label: "Tokyodark", description: "Tokyodark deep-navy dark via tinted-theming base16." },
  { slug: "kanagawa-dragon", file: "kanagawa-dragon", label: "Kanagawa Dragon", description: "Kanagawa darker dragon ink via tinted-theming base16." },
];

/** Scale an #rrggbb hex; f < 1 darkens, f > 1 lightens. */
export function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * f)));
  const rgb = (c(n >> 16) << 16) | (c((n >> 8) & 255) << 8) | c(n & 255);
  return `#${rgb.toString(16).padStart(6, "0")}`;
}

/** base16 variant + base00–0F palette parsed from scheme yaml. */
export function parseBase16Yaml(content: string): {
  variant: "dark" | "light";
  palette: Record<string, string>;
} {
  const palette: Record<string, string> = {};
  for (const m of content.matchAll(
    /base0([0-9A-Fa-f])\s*:\s*["']?(#[0-9a-fA-F]{6})/g,
  )) {
    palette[`base0${m[1].toUpperCase()}`] = m[2];
  }
  if (Object.keys(palette).length !== 16) {
    throw new Error(
      `Expected 16 base colors, got ${Object.keys(palette).length}`,
    );
  }
  const vm = content.match(/^\s*variant\s*:\s*["']?(dark|light)/m);
  return { variant: vm?.[1] === "light" ? "light" : "dark", palette };
}

/**
 * base16 → OmarchyColors shim reusing convertOmarchyToBasalt's mapping.
 * Canonical roles: 00 bg, 01 darker bg, 02 selection, 03 muted, 05 fg,
 * 06 light fg, 08–0F red/orange/yellow/green/cyan/blue/purple/brown.
 */
export function base16ToOmarchyColors(
  palette: Record<string, string>,
  mode: "dark" | "light",
): OmarchyColors {
  return {
    mode,
    accent: palette["base0D"]!,
    selection: palette["base02"]!,
    muted: palette["base03"]!,
    background: palette["base00"]!,
    dark_background: palette["base01"]!,
    darker_background: shade(palette["base01"]!, 0.72),
    lighter_background: palette["base02"]!,
    foreground: palette["base05"]!,
    dark_foreground: palette["base03"]!,
    light_foreground: palette["base06"]!,
    bright_foreground: palette["base07"]!,
    red: palette["base08"]!,
    orange: palette["base09"]!,
    yellow: palette["base0A"]!,
    green: palette["base0B"]!,
    cyan: palette["base0C"]!,
    blue: palette["base0D"]!,
    magenta: palette["base0E"]!,
    brown: palette["base0F"]!,
    bright_red: palette["base08"]!,
    bright_yellow: palette["base0A"]!,
    bright_green: palette["base0B"]!,
    bright_cyan: palette["base0C"]!,
    bright_blue: shade(palette["base0D"]!, 1.18),
    bright_magenta: palette["base0E"]!,
  };
}

async function loadSchemeYaml(file: string): Promise<string> {
  const cached = path.join(CACHE_DIR, `${file}.yaml`);
  if (existsSync(cached)) return readFileSync(cached, "utf8");
  const res = await fetch(`${BASE_URL}/${file}.yaml`);
  if (!res.ok) throw new Error(`fetch ${file}: HTTP ${res.status}`);
  const text = await res.text();
  mkdirSync(CACHE_DIR, { recursive: true });
  writeFileSync(cached, text);
  return text;
}

export async function importBase16Entry(entry: CuratedEntry): Promise<boolean> {
  const yaml = await loadSchemeYaml(entry.file);
  const { variant, palette } = parseBase16Yaml(yaml);
  const theme = convertOmarchyToBasalt(
    entry.slug,
    base16ToOmarchyColors(palette, variant),
  );
  theme.label = entry.label;
  theme.description = entry.description;
  const dest = path.join(BASALT_THEMES_DIR, `${entry.slug}.json`);
  writeFileSync(dest, `${JSON.stringify(theme, null, 2)}\n`);
  console.log(`✓ Ported [${theme.label}] (${theme.mode}) -> ${dest}`);
  return true;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--list") || args.includes("-l")) {
    console.log(`${CURATED_BASE16.length} curated base16 schemes:`);
    for (const e of CURATED_BASE16) {
      const installed = existsSync(
        path.join(BASALT_THEMES_DIR, `${e.slug}.json`),
      );
      console.log(`  ${(installed ? "[installed]" : "[available]").padEnd(12)} ${e.slug}`);
    }
    return;
  }
  const targets =
    args.length > 0 && !args[0]!.startsWith("-")
      ? CURATED_BASE16.filter((e) => args.includes(e.slug))
      : CURATED_BASE16;
  let count = 0;
  for (const entry of targets) {
    if (await importBase16Entry(entry)) count++;
  }
  console.log(`Ported ${count} themes.`);
  rebuildTokens();
}

if (import.meta.main) {
  await main();
}
