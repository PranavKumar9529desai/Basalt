import { afterEach, describe, expect, it } from "vitest";
import { CORE_PLUGINS } from "../components/sections/CorePluginsSection.native";
import { createCommunityRosterStore } from "./communityPluginContext";
import { createLiveThemePreviewStore } from "./liveThemePreviewCore";
import { createSettingsRegistry } from "./registry";
import { registerSettingsSections } from "./registrations";
import { createSettingsDataStore } from "./settings-data";

describe("built-in settings registrations", () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()!();
  });

  it("registers sidebar tabs only for core plugins that declare specs", () => {
    const settingsRegistry = createSettingsRegistry();
    const settingsData = createSettingsDataStore();
    const communityRoster = createCommunityRosterStore();
    const themePreview = createLiveThemePreviewStore({
      effects: {
        applyTheme() {},
        runTransition(_themeId, _shape, _origin, onComplete) {
          onComplete();
        },
        refreshEditorCaches() {},
      },
      getTransitionShape: () => undefined,
      setTheme() {},
    });
    cleanups.push(() => {
      settingsRegistry.dispose();
      settingsData.dispose();
      communityRoster.dispose();
    });

    registerSettingsSections({
      settingsRegistry,
      settingsData,
      themePreview,
      communityRoster,
    });

    const sections = settingsRegistry.getAll();
    const coreSections = sections.filter(
      (section) => section.group === "core-plugins",
    );
    const expectedIds = ["dailies", "periodic-notes", "templates", "tasks"];
    expect(coreSections.map((section) => section.id)).toEqual(expectedIds);
    for (const section of coreSections) {
      expect(section.specs?.length ?? 0, section.id).toBeGreaterThan(0);
    }
    for (const plugin of CORE_PLUGINS) {
      if (expectedIds.includes(plugin.id)) continue;
      expect(
        sections.some((section) => section.pluginId === plugin.id),
        plugin.id,
      ).toBe(false);
    }
    expect(
      sections.filter((section) => section.group === "options"),
    ).toHaveLength(7);
  });
});
