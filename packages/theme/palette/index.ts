/**
 * Palette engine — the single source of truth for Basalt theme colours.
 *
 * A theme is a seed; `deriveOverrides` is the only function that turns a seed into
 * colours. Roles that merely alias another role are not emitted, so the generated
 * theme block stays small and the var() chain in `globals.css` does the wiring.
 */
export { deriveOverrides, type Mode, type Seed } from "./derive";
export { CHROMA, LADDER, ROLE_HUE, type Ladder } from "./ladder";
export { chromaEnvelope, hexToLch, lchToHex, type Lch } from "./oklch";
