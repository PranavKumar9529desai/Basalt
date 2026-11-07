import { themes } from "@workspace/theme/manifest";
import { deriveOverrides } from "@workspace/theme/palette";

/**
 * User contrast preference, applied to the text tiers only.
 *
 * The engine's ladder is the designed default; a preference scales how far each
 * text tier sits from the canvas (−1…+1). Surfaces, borders and accents keep the
 * designed palette, so raising contrast can only help and lowering it still
 * clears the gate minimums. Values are written inline on `<html>`, which beats
 * the theme block, and are removed at level 0.
 */
const TEXT_TOKENS = [
  "text.primary",
  "text.secondary",
  "text.muted",
  "text.tertiary",
  "text.faint",
] as const;

const cssVar = (token: string) => `--sat-${token.replace(/\./g, "-")}`;

export function applyContrastLevel(themeId: string, level: number): void {
  const root = document.documentElement;
  if (!level) {
    for (const token of TEXT_TOKENS) root.style.removeProperty(cssVar(token));
    return;
  }
  const theme = themes.find((candidate) => candidate.id === themeId);
  if (!theme?.seed) return;
  const overrides = deriveOverrides(theme.seed, theme.mode, level);
  for (const token of TEXT_TOKENS) {
    const value = overrides[token];
    if (value) root.style.setProperty(cssVar(token), value);
  }
}
