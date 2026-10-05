import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import os from "node:os";
import path from "node:path";

const BASE_URL =
  "https://raw.githubusercontent.com/tinted-theming/schemes/spec-0.11/base16";
const CACHE_DIR = path.join(os.homedir(), ".cache/basalt/base16");
const THEME_PACKAGE_ROOT = path.resolve(import.meta.dirname, "..");
const BASALT_THEMES_DIR = path.resolve(THEME_PACKAGE_ROOT, "themes");

export interface ColorPalette {
  mode?: "dark" | "light";
  accent?: string;
  selection?: string;
  muted?: string;
  background?: string;
  dark_background?: string;
  darker_background?: string;
  lighter_background?: string;
  foreground?: string;
  dark_foreground?: string;
  light_foreground?: string;
  bright_foreground?: string;
  red?: string;
  yellow?: string;
  orange?: string;
  green?: string;
  cyan?: string;
  blue?: string;
  magenta?: string;
  brown?: string;
  bright_red?: string;
  bright_yellow?: string;
  bright_green?: string;
  bright_cyan?: string;
  bright_blue?: string;
  bright_magenta?: string;
  [key: string]: string | undefined;
}

export interface BasaltThemeJson {
  id: string;
  label: string;
  mode: "dark" | "light";
  description: string;
  overrides: {
    surface: {
      "1": string;
      "2": string;
      "3": string;
    };
    text: {
      primary: string;
      muted: string;
      inverse: string;
    };
    accent: {
      primary: string;
      strong: string;
    };
    layout: {
      border: string;
    };
    editor: {
      background: string;
      inlineBg: string;
      blockquoteBorder: string;
      blockquoteText: string;
      codeBg: string;
      codeMuted: string;
      codeHoverBg: string;
      codeHoverText: string;
      popoverBg: string;
      popoverBorder: string;
      popoverText: string;
      popoverMuted: string;
      popoverActiveBg: string;
      popoverActiveText: string;
      taskAccent: string;
      heading7: string;
    };
    syntax: {
      keyword: string;
      string: string;
      number: string;
      comment: string;
      function: string;
      type: string;
      variable: string;
      operator: string;
      atom: string;
      property: string;
      tag: string;
      attribute: string;
      punctuation: string;
      regexp: string;
      doc: string;
      macro: string;
      meta: string;
      link: string;
      changed: string;
      deleted: string;
      inserted: string;
    };
  };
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

export function base16ToPalette(
  palette: Record<string, string>,
  mode: "dark" | "light",
): ColorPalette {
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

export function convertPaletteToBasalt(
  slug: string,
  colors: ColorPalette,
): BasaltThemeJson {
  const mode = colors.mode === "light" ? "light" : "dark";
  const isLight = mode === "light";

  const bg =
    colors.background || colors.bg || (isLight ? "#fafafa" : "#1e1e2e");
  const darkBg = colors.dark_background || colors.dark_bg || bg;
  const darkerBg = colors.darker_background || colors.darker_bg || darkBg;
  const lighterBg =
    colors.lighter_background ||
    colors.lighter_bg ||
    colors.selection ||
    darkBg;

  const fg =
    colors.foreground || colors.fg || (isLight ? "#24292f" : "#cdd6f4");
  const darkFg = colors.dark_foreground || colors.dark_fg || colors.muted || fg;
  const lightFg = colors.light_foreground || colors.light_fg || fg;

  const accent = colors.accent || colors.blue || "#89b4fa";
  const strongAccent = colors.bright_blue || colors.blue || accent;

  const red = colors.red || "#f38ba8";
  const brightRed = colors.bright_red || red;
  const yellow = colors.yellow || "#f9e2af";
  const brightYellow = colors.bright_yellow || yellow;
  const green = colors.green || "#a6e3a1";
  const brightGreen = colors.bright_green || green;
  const cyan = colors.cyan || "#94e2d5";
  const brightCyan = colors.bright_cyan || cyan;
  const blue = colors.blue || "#89b4fa";
  const brightBlue = colors.bright_blue || blue;
  const magenta = colors.magenta || "#f5c2e7";
  const brightMagenta = colors.bright_magenta || magenta;
  const orange = colors.orange || yellow;

  const border = isLight
    ? colors.selection || colors.dark_background || lighterBg
    : lighterBg;
  const inverseText = isLight
    ? colors.background || "#ffffff"
    : darkerBg || "#101019";

  return {
    id: slug,
    label: slug,
    mode,
    description: `${slug} theme.`,
    overrides: {
      surface: {
        "1": bg,
        "2": darkBg,
        "3": darkerBg,
      },
      text: {
        primary: fg,
        muted: darkFg,
        inverse: inverseText,
      },
      accent: {
        primary: accent,
        strong: strongAccent,
      },
      layout: {
        border,
      },
      editor: {
        background: bg,
        inlineBg: darkBg,
        blockquoteBorder: accent,
        blockquoteText: fg,
        codeBg: darkBg,
        codeMuted: darkFg,
        codeHoverBg: lighterBg,
        codeHoverText: fg,
        popoverBg: bg,
        popoverBorder: border,
        popoverText: fg,
        popoverMuted: darkFg,
        popoverActiveBg: lighterBg,
        popoverActiveText: accent,
        taskAccent: green,
        heading7: fg,
      },
      syntax: {
        keyword: magenta,
        string: green,
        number: orange,
        comment: darkFg,
        function: brightBlue,
        type: yellow,
        variable: lightFg,
        operator: accent,
        atom: orange,
        property: cyan,
        tag: magenta,
        attribute: brightYellow,
        punctuation: darkFg,
        regexp: brightMagenta,
        doc: darkFg,
        macro: brightRed,
        meta: darkFg,
        link: brightCyan,
        changed: yellow,
        deleted: red,
        inserted: brightGreen,
      },
    },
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
