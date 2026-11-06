/**
 * One-shot migration: rewrite every hand-authored theme as a seed.
 *
 * Hue and accent chroma are lifted from the theme's current accent colour, so a
 * theme keeps its identity while its lightness ladder, surface tint, secondary
 * text and syntax hues come from the engine. Run from packages/theme:
 *
 *   bun run scripts/seed-themes.ts
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { hexToLch } from "../palette/oklch";

const THEMES = path.resolve(import.meta.dirname, "..", "themes");
const DEFAULT_ACCENT = "#ff6a00";

function accentOf(overrides: Record<string, unknown>): string {
  const accent = overrides.accent as Record<string, unknown> | undefined;
  const value = accent?.primary;
  return typeof value === "string" && value.startsWith("#") ? value : DEFAULT_ACCENT;
}

let migrated = 0;
for (const file of readdirSync(THEMES).filter((f) => f.endsWith(".json")).sort()) {
  const full = path.join(THEMES, file);
  const raw = JSON.parse(readFileSync(full, "utf8")) as Record<string, unknown>;
  if (raw.seed) continue;

  const lch = hexToLch(accentOf((raw.overrides as Record<string, unknown>) ?? {}));
  if (!lch) {
    console.warn(`skip ${file}: accent is not a hex colour`);
    continue;
  }

  const seed = {
    hue: Math.round(lch.h * 10) / 10,
    chroma: Math.round(Math.min(0.2, Math.max(0.02, lch.c)) * 1000) / 1000,
  };
  const next = {
    id: raw.id,
    label: raw.label,
    mode: raw.mode ?? "dark",
    description: raw.description ?? "",
    seed,
  };
  writeFileSync(full, `${JSON.stringify(next, null, 2)}\n`);
  migrated += 1;
}

console.log(`seed-themes: ${migrated} theme(s) rewritten as seeds`);
