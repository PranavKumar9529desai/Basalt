import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { execSync } from "node:child_process";

export interface OmarchyColors {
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

interface BasaltThemeJson {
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

const KNOWN_THEME_METADATA: Record<string, { label: string; description: string }> = {
  "osaka-jade": {
    label: "Osaka Jade",
    description: "Deep forest green and warm paper palette.",
  },
  "tokyo-night": {
    label: "Tokyo Night",
    description: "Clean dark blue Tokyo nightscape palette.",
  },
  kanagawa: {
    label: "Kanagawa",
    description: "Wave-inspired Katsushika Hokusai dark palette.",
  },
  "rose-pine": {
    label: "Rose Pine Dawn",
    description: "Minimalist warm paper and muted pine palette.",
  },
  gruvbox: {
    label: "Gruvbox",
    description: "Retro groove warm autumnal dark palette.",
  },
  everforest: {
    label: "Everforest",
    description: "Natural comfortable green and warm earthy tones.",
  },
  nord: {
    label: "Nord",
    description: "Arctic, north-bluish clean and elegant dark palette.",
  },
  "matte-black": {
    label: "Matte Black",
    description: "Deep pitch-black minimalist high-contrast theme.",
  },
  "flexoki-light": {
    label: "Flexoki Light",
    description: "Inky, warm paper reading palette.",
  },
  vantablack: {
    label: "Vantablack",
    description: "Extreme black OLED contrast palette.",
  },
  miasma: {
    label: "Miasma",
    description: "Earthy, muted botanical swamp dark palette.",
  },
  solitude: {
    label: "Solitude",
    description: "Cool slate and desolate winter dusk palette.",
  },
  "retro-82": {
    label: "Retro 82",
    description: "1980s warm terminal and phosphor palette.",
  },
  hackerman: {
    label: "Hackerman",
    description: "Cyberpunk high-voltage electric matrix green.",
  },
  ristretto: {
    label: "Ristretto",
    description: "Rich espresso dark coffee and warm coral peach.",
  },
  ethereal: {
    label: "Ethereal",
    description: "Dreamy cosmic twilight lavender and apricot sky.",
  },
  lupine: {
    label: "Lupine",
    description: "Clean modern light theme with vibrant royal cobalt.",
  },
  lumon: {
    label: "Lumon",
    description: "Cold retro-futuristic corporate petrol and ice blue.",
  },
  white: {
    label: "White",
    description: "Stark minimalist pure black on white paper.",
  },
  odyssey: {
    label: "Odyssey",
    description: "Deep celestial space and nebula cyan palette.",
  },
};

export const INITIAL_CURATED_SLUGS = [
  "osaka-jade",
  "tokyo-night",
  "kanagawa",
  "rose-pine",
  "gruvbox",
  "everforest",
  "nord",
  "matte-black",
];

const THEME_PACKAGE_ROOT = path.resolve(import.meta.dirname, "..");
const BASALT_THEMES_DIR = path.resolve(THEME_PACKAGE_ROOT, "themes");

const SEARCH_DIRS = [
  "/usr/share/omarchy/themes",
  path.join(os.homedir(), ".config/omarchy/themes"),
];

/**
 * Parses simple TOML files specifically matching Omarchy colors.toml format:
 * key = "value" or key = 'value'
 */
export function parseOmarchyColorsToml(content: string): OmarchyColors {
  const result: OmarchyColors = {};
  const lines = content.split("\n");

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    const match = line.match(/^([a-zA-Z0-9_-]+)\s*=\s*(.*)$/);
    if (match) {
      const key = match[1];
      const rest = match[2].trim();
      if (rest.startsWith('"')) {
        const endQuote = rest.indexOf('"', 1);
        if (endQuote !== -1) {
          result[key] = rest.slice(1, endQuote);
          continue;
        }
      } else if (rest.startsWith("'")) {
        const endQuote = rest.indexOf("'", 1);
        if (endQuote !== -1) {
          result[key] = rest.slice(1, endQuote);
          continue;
        }
      }
      const commentIdx = rest.indexOf("#");
      result[key] = (commentIdx !== -1 ? rest.slice(0, commentIdx) : rest).trim();
    }
  }

  return result;
}

function toTitleCase(slug: string): string {
  return slug
    .split("-")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

/**
 * ANSI/Alacritty-format sources (background/foreground/color0-15, no
 * dark_background/muted keys) mapped onto the canonical OmarchyColors roles.
 * Roles: 0 bg, 8 darker bg, 7 muted, 15 bright fg; 1/9 red, 2/10 green,
 * 3/11 yellow(+orange), 4/12 blue, 5/13 magenta, 6/14 cyan.
 */
export function ansiColorsToOmarchy(colors: OmarchyColors): OmarchyColors {
  if (colors.dark_background || colors.muted || colors.color0 === undefined)
    return colors;
  return {
    ...colors,
    dark_background: colors.color8,
    darker_background: colors.color0,
    lighter_background: colors.selection_background,
    dark_foreground: colors.color8,
    light_foreground: colors.color7,
    bright_foreground: colors.color15,
    red: colors.color1,
    yellow: colors.color3,
    orange: colors.color11,
    green: colors.color2,
    cyan: colors.color6,
    blue: colors.color4,
    magenta: colors.color5,
    brown: colors.color3,
    bright_red: colors.color9,
    bright_yellow: colors.color11,
    bright_green: colors.color10,
    bright_cyan: colors.color14,
    bright_blue: colors.color12,
    bright_magenta: colors.color13,
  };
}
/**
 * Maps Omarchy colors.toml dictionary to a Basalt theme JSON structure.
 */
export function convertOmarchyToBasalt(
  slug: string,
  colors: OmarchyColors,
): BasaltThemeJson {
  const mode = colors.mode === "light" ? "light" : "dark";
  const isLight = mode === "light";

  const meta = KNOWN_THEME_METADATA[slug] || {
    label: toTitleCase(slug),
    description: `${toTitleCase(slug)} ported from Omarchy.`,
  };

  const bg = colors.background || colors.bg || (isLight ? "#fafafa" : "#1e1e2e");
  const darkBg = colors.dark_background || colors.dark_bg || bg;
  const darkerBg = colors.darker_background || colors.darker_bg || darkBg;
  const lighterBg = colors.lighter_background || colors.lighter_bg || colors.selection || darkBg;

  const fg = colors.foreground || colors.fg || (isLight ? "#24292f" : "#cdd6f4");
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

  const border = isLight ? (colors.selection || colors.dark_background || lighterBg) : lighterBg;
  const inverseText = isLight ? (colors.background || "#ffffff") : (darkerBg || "#101019");

  return {
    id: slug,
    label: meta.label,
    mode,
    description: meta.description,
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

/**
 * Finds all available Omarchy themes on the system.
 */
export function discoverOmarchyThemes(): Map<string, string> {
  const map = new Map<string, string>(); // slug -> path to colors.toml

  for (const dir of SEARCH_DIRS) {
    if (!existsSync(dir)) continue;
    try {
      const entries = readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const slug = entry.name.toLowerCase();
        const colorsToml = path.join(dir, entry.name, "colors.toml");
        if (existsSync(colorsToml) && !map.has(slug)) {
          map.set(slug, colorsToml);
        }
      }
    } catch {
      // Ignored if cannot read
    }
  }

  return map;
}

/**
 * Imports a theme by slug or path.
 */
export function importTheme(slugOrPath: string, themesMap?: Map<string, string>): boolean {
  let colorsPath = slugOrPath;
  let slug = path.basename(slugOrPath).replace(/\.toml$/, "");

  if (!existsSync(colorsPath)) {
    const map = themesMap || discoverOmarchyThemes();
    const found = map.get(slugOrPath.toLowerCase());
    if (!found) {
      console.error(`Theme "${slugOrPath}" not found in Omarchy theme directories.`);
      return false;
    }
    colorsPath = found;
    slug = slugOrPath.toLowerCase();
  }

  const content = readFileSync(colorsPath, "utf8");
  const colors = ansiColorsToOmarchy(parseOmarchyColorsToml(content));
  const basaltTheme = convertOmarchyToBasalt(slug, colors);

  const destFile = path.join(BASALT_THEMES_DIR, `${slug}.json`);
  writeFileSync(destFile, `${JSON.stringify(basaltTheme, null, 2)}\n`);
  console.log(`✓ Ported [${basaltTheme.label}] (${basaltTheme.mode}) -> ${destFile}`);
  return true;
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

function main() {
  const args = process.argv.slice(2);
  const themesMap = discoverOmarchyThemes();

  if (args.includes("--list") || args.includes("-l")) {
    console.log(`Discovered ${themesMap.size} Omarchy themes:`);
    for (const [slug, file] of themesMap.entries()) {
      const alreadyInstalled = existsSync(path.join(BASALT_THEMES_DIR, `${slug}.json`));
      const badge = alreadyInstalled ? "[installed]" : "[available]";
      console.log(`  ${badge.padEnd(12)} ${slug.padEnd(24)} (${file})`);
    }
    return;
  }

  if (args.includes("--all")) {
    console.log(`Porting all ${themesMap.size} Omarchy themes...`);
    let count = 0;
    for (const slug of themesMap.keys()) {
      if (importTheme(slug, themesMap)) count++;
    }
    console.log(`Ported ${count} themes.`);
    rebuildTokens();
    return;
  }

  // Specified slugs or default initial batch
  const slugsToImport =
    args.length > 0 && !args[0].startsWith("-")
      ? args
      : INITIAL_CURATED_SLUGS;

  console.log(`Importing target Omarchy themes (${slugsToImport.join(", ")})...`);
  let importedCount = 0;
  for (const slug of slugsToImport) {
    if (importTheme(slug, themesMap)) importedCount++;
  }

  if (importedCount > 0) {
    rebuildTokens();
    console.log(`Successfully imported ${importedCount} themes and rebuilt manifest!`);
  }
}

if (import.meta.main) {
  main();
}
