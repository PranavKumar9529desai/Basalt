import type { GraphLayoutMode } from "../types";

const LEGACY_LAYOUT_MODES: Record<string, GraphLayoutMode> = {
  clustered: "auto",
};

/** Migrate persisted layout modes; legacy `clustered` maps to `auto` once. */
export function migrateLayoutMode(raw: unknown): GraphLayoutMode {
  if (raw === "auto" || raw === "classic" || raw === "map") return raw;
  if (typeof raw === "string" && raw in LEGACY_LAYOUT_MODES) {
    return LEGACY_LAYOUT_MODES[raw] ?? "auto";
  }
  return "auto";
}
