import { mountAppearanceSection } from "../components/sections/AppearanceSection.native";
import {
  CORE_PLUGINS,
  mountCorePluginsSection,
} from "../components/sections/CorePluginsSection.native";
import { mountCommunityPluginsSection } from "../components/sections/CommunityPluginsSection.native";
import { mountGeneralSection } from "../components/sections/GeneralSection.native";
import { mountHotkeysSection } from "../components/sections/HotkeysSection.native";
import type { SettingsRegistry } from "./registry";
import type { SettingsDataStore } from "./settings-data";
import type { LiveThemePreviewStore } from "./liveThemePreviewCore";
import type { CommunityPluginRoster } from "./communityPluginContext";
import type { ReadonlySignal } from "@workspace/utils/pure";
import { createAppearanceSpecs } from "./specs/appearance";
import {
  DAILIES_SPECS,
  EDITOR_SPECS,
  FILES_LINKS_SPECS,
  PERIODIC_NOTES_SPECS,
  TASKS_SPECS,
  TEMPLATES_SPECS,
} from "./specs";

/**
 * Boot-time settings section registrations (ADR-030 §1 / spec §7.2).
 *
 * Imported once by `deferred.ts` for its side effects — the same
 * `settingsRegistry.register(...)` path third-party plugins use. Options are
 * the built-in preference pages; core-plugin sections are gated by the Core
 * plugins manager's enabled state (a plugin disabled there disappears from
 * the sidebar instantly).
 */

/** Plugin-gated visibility: absent from `enabledPlugins` = enabled. */
export interface SettingsRegistrationHost {
  readonly settingsData: SettingsDataStore;
  readonly settingsRegistry: SettingsRegistry;
  readonly themePreview: LiveThemePreviewStore;
  readonly communityRoster: { readonly roster: ReadonlySignal<CommunityPluginRoster | null> };
}

// Options — built-in preference pages.
export function registerSettingsSections(host: SettingsRegistrationHost): void {
const { settingsRegistry: registry, settingsData, themePreview } = host;
const existingIds = new Set(registry.getAll().map((section) => section.id));
const register = (section: Parameters<SettingsRegistry["register"]>[0]): void => {
  if (existingIds.has(section.id)) return;
  registry.register(section);
  existingIds.add(section.id);
};
const pluginEnabled = (id: string) => () =>
  (settingsData.get("enabledPlugins") as Record<string, boolean>)[id] !== false;
register({
  id: "general",
  label: "General",
  group: "options",
  icon: "settings",
  order: 0,
  description: "App version, updates, language, and help.",
  mount: (container, ctx) =>
    mountGeneralSection(container, {
      query: ctx.query,
      container: ctx.container,
      getEndpoints: ctx.getEndpoints,
      settingsData,
      updates: ctx.updates,
    }),
});

register({
  id: "appearance",
  label: "Appearance",
  group: "options",
  icon: "palette",
  order: 1,
  description: "Themes, colors, typography, interface scaling, and CSS snippets.",
  mount: (container, ctx) =>
    mountAppearanceSection(container, {
      query: ctx.query,
      container: ctx.container,
      getEndpoints: ctx.getEndpoints,
      settingsData,
      themePreview,
      specs: createAppearanceSpecs(),
    }),
});

register({
  id: "editor",
  label: "Editor",
  group: "options",
  icon: "file-text",
  order: 2,
  description: "Editing behavior and default view mode.",
  specs: EDITOR_SPECS,
});

register({
  id: "files-links",
  label: "Files and links",
  group: "options",
  icon: "folder",
  order: 3,
  description:
    "Where new notes and attachments live, and how links are written.",
  specs: FILES_LINKS_SPECS,
});

register({
  id: "hotkeys",
  label: "Hotkeys",
  group: "options",
  icon: "keyboard",
  order: 4,
  description: "Customize the keyboard shortcut for any command.",
  mount: (container, ctx) =>
    mountHotkeysSection(container, {
      keymap: ctx.keymap,
      container: ctx.container,
    }),
});

register({
  id: "core-plugins",
  label: "Core plugins",
  group: "options",
  icon: "puzzle",
  order: 5,
  description: "Enable and configure built-in plugins.",
  mount: (container, ctx) =>
    mountCorePluginsSection(container, {
      container: ctx.container,
      settingsData,
      registry,
      setActiveSection: ctx.setActiveSection,
    }),
});

register({
  id: "community-plugins",
  label: "Community plugins",
  group: "options",
  icon: "users",
  order: 6,
  description: "Manage third-party plugins.",
  mount: (container) =>
    mountCommunityPluginsSection(container, {
      roster: host.communityRoster.roster,
    }),
});

// ─── Core plugins — settings tabs for plugins with configurable options ──
// (ADR-046: core plugins are self-contained first parties; only plugins
// that declare specs get a tab here, matching Obsidian's "Core plugins"
// sidebar group that lists enabled plugins with settings pages.)
for (const plugin of CORE_PLUGINS) {
  const specs =
    plugin.id === "templates"
      ? TEMPLATES_SPECS
      : plugin.id === "dailies"
        ? DAILIES_SPECS
        : plugin.id === "tasks"
          ? TASKS_SPECS
          : plugin.id === "periodic-notes"
            ? PERIODIC_NOTES_SPECS
            : undefined;
  if (!specs) continue;
  register({
    id: plugin.id,
    label: plugin.name,
    group: "core-plugins",
    icon: plugin.icon,
    order: CORE_PLUGINS.indexOf(plugin),
    pluginId: plugin.id,
    isEnabled: pluginEnabled(plugin.id),
    description: plugin.description,
    specs,
  });
}
}
