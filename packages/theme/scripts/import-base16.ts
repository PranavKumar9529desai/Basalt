import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { hexToLch } from "../palette/oklch";

const BASE_URL =
  "https://raw.githubusercontent.com/tinted-theming/schemes/spec-0.11/base16";
const CACHE_DIR = path.join(os.homedir(), ".cache/basalt/base16");
const THEME_PACKAGE_ROOT = path.resolve(import.meta.dirname, "..");
const BASALT_THEMES_DIR = path.resolve(THEME_PACKAGE_ROOT, "themes");

export interface ColorPalette {
  mode?: "dark" | "light";
  /** The scheme's accent — the only colour that carries theme identity. */
  accent?: string;
  blue?: string;
}

export interface BasaltThemeJson {
  id: string;
  label: string;
  mode: "dark" | "light";
  description: string;
  /** Accent identity only — the palette engine owns every colour (ADR-094). */
  seed: { hue: number; chroma: number };
}

interface CuratedEntry {
  /** Basalt theme id (must not collide with existing themes/*.json). */
  slug: string;
  /** base16 scheme filename without .yaml. */
  file: string;
  label: string;
  description: string;
}

export const CURATED_BASE16: CuratedEntry[] = [
  {
    slug: "catppuccin-frappe",
    file: "catppuccin-frappe",
    label: "Catppuccin Frappé",
    description: "Catppuccin mid-dark frappé via tinted-theming base16.",
  },
  {
    slug: "catppuccin-macchiato",
    file: "catppuccin-macchiato",
    label: "Catppuccin Macchiato",
    description: "Catppuccin mid-dark macchiato via tinted-theming base16.",
  },
  {
    slug: "tokyo-night-moon",
    file: "tokyo-night-moon",
    label: "Tokyo Night Moon",
    description: "Tokyo Night moon blue dark via tinted-theming base16.",
  },
  {
    slug: "tokyo-night-light",
    file: "tokyo-night-light",
    label: "Tokyo Night Light",
    description: "Tokyo Night light via tinted-theming base16.",
  },
  {
    slug: "gruvbox-light",
    file: "gruvbox-light",
    label: "Gruvbox Light",
    description: "Gruvbox warm autumnal light via tinted-theming base16.",
  },
  {
    slug: "gruvbox-dark-hard",
    file: "gruvbox-dark-hard",
    label: "Gruvbox Dark Hard",
    description: "Gruvbox high-contrast hard dark via tinted-theming base16.",
  },
  {
    slug: "everforest-light",
    file: "everforest-light-medium",
    label: "Everforest Light",
    description:
      "Everforest comfortable green light via tinted-theming base16.",
  },
  {
    slug: "ayu-dark",
    file: "ayu-dark",
    label: "Ayu Dark",
    description: "Ayu bright dark via tinted-theming base16.",
  },
  {
    slug: "ayu-light",
    file: "ayu-light",
    label: "Ayu Light",
    description: "Ayu bright light via tinted-theming base16.",
  },
  {
    slug: "ayu-mirage",
    file: "ayu-mirage",
    label: "Ayu Mirage",
    description: "Ayu mirage blue-grey dark via tinted-theming base16.",
  },
  {
    slug: "horizon-dark",
    file: "horizon-dark",
    label: "Horizon Dark",
    description: "Horizon sunset dark via tinted-theming base16.",
  },
  {
    slug: "horizon-light",
    file: "horizon-light",
    label: "Horizon Light",
    description: "Horizon sunset light via tinted-theming base16.",
  },
  {
    slug: "one-light",
    file: "one-light",
    label: "One Light",
    description: "Atom One light via tinted-theming base16.",
  },
  {
    slug: "github-light",
    file: "github",
    label: "GitHub Light",
    description: "GitHub Primer light via tinted-theming base16.",
  },
  {
    slug: "github-dark",
    file: "github-dark",
    label: "GitHub Dark",
    description: "GitHub Primer dark via tinted-theming base16.",
  },
  {
    slug: "monokai",
    file: "monokai",
    label: "Monokai",
    description: "Monokai classic warm dark via tinted-theming base16.",
  },
  {
    slug: "kanagawa-dragon",
    file: "kanagawa-dragon",
    label: "Kanagawa Dragon",
    description: "Kanagawa darker dragon ink via tinted-theming base16.",
  },
];

/** Scale an #rrggbb hex; f < 1 darkens, f > 1 lightens. */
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

export function base16ToPalette(
  palette: Record<string, string>,
  mode: "dark" | "light",
): ColorPalette {
  // base0D is base16's "blue" slot and is what a scheme's accent usually is.
  return { mode, accent: palette["base0D"]!, blue: palette["base0D"]! };
}

/**
 * Port a base16 scheme as a seed.
 *
 * base16 is a 16-colour *terminal* palette: its `base00-07` are shades of the
 * background, not a perceptually spaced surface ramp, and `base08-0F` are ANSI
 * hues chosen for terminal legibility. Mapping those slots onto Basalt's UI roles
 * by index is what made ported themes uneven. Only the scheme's accent (its blue,
 * or the scheme's declared accent) survives as identity; the ladder supplies
 * everything else.
 */
export function convertPaletteToBasalt(
  slug: string,
  colors: ColorPalette,
): BasaltThemeJson {
  const mode = colors.mode === "light" ? "light" : "dark";
  const accent = colors.accent || colors.blue || (mode === "light" ? "#086ddd" : "#89b4fa");
  const lch = hexToLch(accent);
  const seed = lch
    ? {
        hue: Math.round(lch.h * 10) / 10,
        chroma: Math.round(Math.min(0.2, Math.max(0.02, lch.c)) * 1000) / 1000,
      }
    : { hue: 250, chroma: 0.12 };

  return {
    id: slug,
    label: slug,
    mode,
    description: `${slug} theme.`,
    seed,
  };
}

export function rebuildTokens(): void {
  console.log("Rebuilding Basalt design tokens & manifest...");
  try {
    execSync("bun run build.ts", {
      cwd: THEME_PACKAGE_ROOT,
      stdio: "inherit",
    });
  } catch (err) {
    console.error("Failed to run build.ts:", err);
  }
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
  const theme = convertPaletteToBasalt(
    entry.slug,
    base16ToPalette(palette, variant),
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
      console.log(
        `  ${(installed ? "[installed]" : "[available]").padEnd(12)} ${e.slug}`,
      );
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
