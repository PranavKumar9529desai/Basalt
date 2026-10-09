//! Pre-paint window background colour, derived from the active theme.
//!
//! The white flash before first paint is a *native window* clear colour, not a
//! CSS one, so it has to be known in `run()` - before `setup()` builds the
//! window and before any webview exists. Hardcoding it drifts the moment the
//! user picks another theme, so the value is scraped at compile time from the
//! same generated stylesheet the frontend paints
//! (`packages/theme/build.ts` -> `packages/ui/src/styles/globals.css`). One
//! source of truth, no second table to maintain.

use std::collections::HashMap;
use std::sync::OnceLock;

/// Generated `--sat-*` token stylesheet. Compiled in so the lookup survives
/// without shipping the CSS file beside the executable.
const THEME_CSS: &str = include_str!("../../../../../packages/ui/src/styles/globals.css");

/// Key the `:root` block is filed under. The default theme declares no
/// `[data-theme]` block of its own (`dark.json` only overrides `excalidraw`),
/// so `:root` *is* its value - which is what makes a missing or unreadable
/// theme setting land on the Basalt baseline.
const ROOT_KEY: &str = ":root";

/// Baseline of last resort, used only if `THEME_CSS` ever stops parsing. Same
/// value as `tokens/base.json` -> `palette.surface1`.
const FALLBACK: (u8, u8, u8) = (0x0d, 0x0e, 0x12);

/// theme id -> `#rrggbb` of that theme's `--sat-surface-1`.
fn surfaces() -> &'static HashMap<&'static str, &'static str> {
    static SURFACES: OnceLock<HashMap<&'static str, &'static str>> = OnceLock::new();
    SURFACES.get_or_init(|| {
        let mut map = HashMap::new();
        // `build.ts` emits one declaration per line and one selector per line,
        // so a line scan is enough - no CSS parser needed.
        let mut current = "";
        for line in THEME_CSS.lines() {
            let line = line.trim();
            if line == ":root {" {
                current = ROOT_KEY;
            } else if let Some(rest) = line.strip_prefix("[data-theme=\"") {
                if let Some(end) = rest.find('"') {
                    current = &rest[..end];
                }
            } else if let Some(value) = line.strip_prefix("--sat-surface-1:") {
                let hex = value.trim().trim_end_matches(';').trim();
                if !current.is_empty() && hex.starts_with('#') && hex.len() == 7 {
                    map.insert(current, hex);
                }
            }
        }
        map
    })
}

/// `(r, g, b)` of the theme's `--sat-surface-1` - the colour the app paints
/// behind everything, so the one the window must clear to before the first
/// frame. Unknown or absent ids fall back to the dark baseline.
pub fn surface_rgb(theme_id: &str) -> (u8, u8, u8) {
    let hex = surfaces()
        .get(theme_id)
        .or_else(|| surfaces().get(ROOT_KEY))
        .copied()
        .unwrap_or("#0d0e12");
    parse_hex(hex).unwrap_or(FALLBACK)
}

/// `#rrggbb` -> `(r, g, b)`.
fn parse_hex(hex: &str) -> Option<(u8, u8, u8)> {
    let digits = hex.strip_prefix('#')?;
    if digits.len() != 6 || !digits.is_ascii() {
        return None;
    }
    Some((
        u8::from_str_radix(&digits[0..2], 16).ok()?,
        u8::from_str_radix(&digits[2..4], 16).ok()?,
        u8::from_str_radix(&digits[4..6], 16).ok()?,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The whole lookup is a scrape of a generated file, so this stands guard
    /// on the emitter: a reformatted or minified `globals.css` would yield a
    /// near-empty map and silently regress every app to the dark baseline.
    #[test]
    fn scrapes_every_theme_and_the_baseline() {
        let map = surfaces();
        assert!(
            map.len() >= 70,
            "only {} surface entries scraped from globals.css",
            map.len()
        );
        assert_eq!(map.get(ROOT_KEY), Some(&"#0d0e12"));
        assert_eq!(map.get("ayu-dark"), Some(&"#0b0e14"));
        assert_eq!(surface_rgb("ayu-dark"), (0x0b, 0x0e, 0x14));
        assert_eq!(surface_rgb("github-light"), (0xff, 0xff, 0xff));
        assert_eq!(surface_rgb("vantablack"), (0x00, 0x00, 0x00));
    }

    /// `dark` has no surface override of its own, and an unknown id must land
    /// in the same place - both on the baseline, not on black or white.
    #[test]
    fn baseline_is_the_default_theme_and_the_unknown_id() {
        assert_eq!(surface_rgb("dark"), FALLBACK);
        assert_eq!(surface_rgb("no-such-theme"), FALLBACK);
        assert_eq!(surface_rgb(""), FALLBACK);
    }
}
