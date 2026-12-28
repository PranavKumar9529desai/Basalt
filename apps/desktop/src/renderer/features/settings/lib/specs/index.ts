import type { SettingItemSpec } from "../../types";
import { APPEARANCE_SPECS } from "./appearance";
import { DAILIES_SPECS } from "./dailies";
import { EDITOR_SPECS } from "./editor";
import { FILES_LINKS_SPECS } from "./filesLinks";
import { GENERAL_SPECS } from "./general";
import { TASKS_SPECS } from "./tasks";
import { PERIODIC_NOTES_SPECS } from "./periodicNotes";
import { TEMPLATES_SPECS } from "./templates";

// Managed exclusively by the Core plugins manager; indexed here so schema
// coverage and deep search stay complete without a dead General row.
const CORE_PLUGIN_STATE_SPECS: readonly SettingItemSpec[] = Object.freeze([
  {
    key: "enabledPlugins",
    name: "Core plugins",
    description:
      "Per-core-plugin enabled flags. Managed from the Core plugins manager.",
    type: "text",
    hidden: true,
    keywords: ["plugin", "core", "enable", "disable"],
  },
]);

const APPEARANCE_MANAGED_SPECS: readonly SettingItemSpec[] = Object.freeze([
  {
    key: "theme",
    name: "Theme",
    description: "Color scheme selected through the theme picker.",
    type: "text",
    hidden: true,
    keywords: ["theme", "palette", "dark", "light"],
  },
  {
    key: "themeTransitionShape",
    name: "Theme transition shape",
    description:
      "Geometry used when animating between themes, chosen in the theme picker.",
    type: "text",
    hidden: true,
    keywords: ["theme", "transition", "animation", "shape"],
  },
]);

/**
 * Aggregated declarative specs map — section id → item specs
 * (ADR-030 §2 / spec §8). Custom-component sections (hotkeys, plugin
 * managers) are not present here; they render via their component.
 */
export const CORE_SPECS: Record<string, readonly SettingItemSpec[]> = Object.freeze({
  general: GENERAL_SPECS,
  appearance: [...APPEARANCE_SPECS, ...APPEARANCE_MANAGED_SPECS],
  editor: EDITOR_SPECS,
  "files-links": FILES_LINKS_SPECS,
  "core-plugins": CORE_PLUGIN_STATE_SPECS,
  templates: TEMPLATES_SPECS,
  dailies: DAILIES_SPECS,
  tasks: TASKS_SPECS,
  "periodic-notes": PERIODIC_NOTES_SPECS,
});

export { GENERAL_SPECS } from "./general";


export { TEMPLATES_SPECS } from "./templates";
export { DAILIES_SPECS } from "./dailies";
export { TASKS_SPECS } from "./tasks";
export { EDITOR_SPECS } from "./editor";
export { FILES_LINKS_SPECS } from "./filesLinks";
export { PERIODIC_NOTES_SPECS } from "./periodicNotes";
/** Does a spec item match the query? Name, description, or declared keywords. */
export function specMatches(spec: SettingItemSpec, q: string): boolean {
  if (spec.name.toLowerCase().includes(q)) return true;
  if (
    typeof spec.description === "string" &&
    spec.description.toLowerCase().includes(q)
  )
    return true;
  return (spec.keywords ?? []).some((k) => k.toLowerCase().includes(q));
}
