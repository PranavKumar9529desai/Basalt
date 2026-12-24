import { describe, expect, it } from "vitest";

import {
  applySettingsChange,
  createSettingsValues,
  EDITOR_FONT_SIZE_BOUNDS,
  mergeSettingsValues,
  normalizeSettingValue,
  SETTINGS_DEFAULTS,
  ZOOM_BOUNDS,
} from "./lib/settingsCore";
import { activateSettingsRuntime, settingsRuntimeDescriptor } from "./runtime";

describe("settings runtime activation", () => {
  it("exposes descriptor metadata and normalized default/initial values", () => {
    expect(settingsRuntimeDescriptor.id).toBe("settings");
    expect(settingsRuntimeDescriptor.name).toBe("settings");
    expect(settingsRuntimeDescriptor.activate).toBe(activateSettingsRuntime);

    const runtime = activateSettingsRuntime();
    expect(runtime.id).toBe("settings");
    expect(runtime.name).toBe("settings");
    expect(runtime.getSnapshot()).toBe(runtime.controller.getSnapshot());
    expect(runtime.getSetting("zoomLevel")).toBe(100);
    expect(runtime.getSetting("editorFontSize")).toBe(16);
    expect(runtime.getSetting("pasteMediaFetch")).toBe("all");
    expect(runtime.getSetting("theme")).toBe(SETTINGS_DEFAULTS.theme);
    runtime.dispose();

    const custom = activateSettingsRuntime({
      initialValues: {
        theme: "dracula",
        pasteMediaFetch: true,
        zoomLevel: 130,
      },
    });
    expect(custom.getSetting("theme")).toBe("dracula");
    expect(custom.getSetting("pasteMediaFetch")).toBe("all");
    expect(custom.getSetting("zoomLevel")).toBe(130);
    expect(custom.getSetting("editorFontSize")).toBe(16);
    custom.dispose();
  });

  it("updates settings, persists user writes, and handles merged/reset changes", () => {
    const persisted: Array<[string, unknown]> = [];
    const runtime = activateSettingsRuntime({
      persist: (key, value) => {
        persisted.push([key, value]);
      },
    });
    const snapshots: Array<Readonly<Record<string, unknown>>> = [];
    runtime.subscribe((values) => snapshots.push(values));

    runtime.setSetting("theme", "light");
    expect(runtime.getSetting("theme")).toBe("light");
    expect(runtime.getSnapshot().theme).toBe("light");
    expect(persisted).toEqual([["theme", "light"]]);
    expect(snapshots).toHaveLength(1);

    runtime.setSetting("pasteMediaFetch", "off");
    runtime.setSetting("pasteMediaFetch", true as never);
    expect(runtime.getSetting("pasteMediaFetch")).toBe("all");
    expect(persisted.at(-1)).toEqual(["pasteMediaFetch", "all"]);

    runtime.controller.applySettingsChanged("accentColor", "#123456");
    expect(runtime.getSetting("accentColor")).toBe("#123456");
    const persistedBefore = persisted.length;
    runtime.controller.applySettingsChanged("accentColor", undefined);
    expect("accentColor" in runtime.getSnapshot()).toBe(false);
    expect(persisted).toHaveLength(persistedBefore);

    runtime.mergeSettings({ theme: "nord", pasteMediaFetch: false });
    expect(runtime.getSetting("theme")).toBe("nord");
    expect(runtime.getSetting("pasteMediaFetch")).toBe("off");
    expect(persisted).toHaveLength(persistedBefore);

    runtime.resetSettings(["theme", "pasteMediaFetch"]);
    expect(runtime.getSetting("theme")).toBe(SETTINGS_DEFAULTS.theme);
    expect(runtime.getSetting("pasteMediaFetch")).toBe("all");
    expect(persisted).toHaveLength(persistedBefore);
    runtime.dispose();
  });

  it("steps and resets bounded numeric settings with clamping", () => {
    const persisted: Array<[string, unknown]> = [];
    const runtime = activateSettingsRuntime({
      persist: (key, value) => {
        persisted.push([key, value]);
      },
    });

    runtime.setSetting("zoomLevel", 195);
    expect(runtime.stepBoundedSetting("zoomLevel", 10, ZOOM_BOUNDS)).toBe(200);
    expect(persisted.at(-1)).toEqual(["zoomLevel", 200]);

    expect(runtime.stepBoundedSetting("zoomLevel", -500, ZOOM_BOUNDS)).toBe(50);
    expect(persisted.at(-1)).toEqual(["zoomLevel", 50]);

    expect(runtime.resetBoundedSetting("zoomLevel", ZOOM_BOUNDS)).toBe(100);
    expect(runtime.getSetting("zoomLevel")).toBe(100);
    expect(persisted.at(-1)).toEqual(["zoomLevel", 100]);
    const countAfterReset = persisted.length;
    expect(runtime.resetBoundedSetting("zoomLevel", ZOOM_BOUNDS)).toBe(100);
    expect(persisted).toHaveLength(countAfterReset);

    runtime.setSetting("editorFontSize", 25);
    expect(
      runtime.stepBoundedSetting(
        "editorFontSize",
        -2,
        EDITOR_FONT_SIZE_BOUNDS,
      ),
    ).toBe(23);
    expect(runtime.getSetting("editorFontSize")).toBe(23);
    expect(persisted.at(-1)).toEqual(["editorFontSize", 23]);
    runtime.dispose();
  });

  it("reset restores defaults and dispose clears listeners and fences updates", () => {
    const persisted: Array<[string, unknown]> = [];
    const runtime = activateSettingsRuntime({
      initialValues: { theme: "dracula", zoomLevel: 140 },
      persist: (key, value) => {
        persisted.push([key, value]);
      },
    });
    let notifications = 0;
    runtime.subscribe(() => {
      notifications += 1;
    });

    runtime.setSetting("theme", "light");
    expect(notifications).toBe(1);
    expect(persisted).toHaveLength(1);

    runtime.reset();
    expect(notifications).toBe(2);
    expect(runtime.getSetting("theme")).toBe(SETTINGS_DEFAULTS.theme);
    expect(runtime.getSetting("zoomLevel")).toBe(100);

    runtime.dispose();
    runtime.dispose();
    expect(notifications).toBe(2);
    expect(runtime.getSetting("theme")).toBe(SETTINGS_DEFAULTS.theme);
    expect(persisted).toHaveLength(1);

    runtime.setSetting("theme", "solarized");
    runtime.mergeSettings({ theme: "nord" });
    runtime.resetSettings(["theme"]);
    runtime.controller.applySettingsChanged("theme", "light");
    runtime.reset();
    expect(runtime.getSetting("theme")).toBe(SETTINGS_DEFAULTS.theme);
    expect(persisted).toHaveLength(1);
    expect(runtime.stepBoundedSetting("zoomLevel", 10, ZOOM_BOUNDS)).toBe(100);
    expect(runtime.resetBoundedSetting("zoomLevel", ZOOM_BOUNDS)).toBe(100);
    const unsubscribe = runtime.subscribe(() => {
      notifications += 1;
    });
    unsubscribe();
    expect(notifications).toBe(2);
  });
});

describe("settings core value helpers", () => {
  it("normalizes pasteMediaFetch and preserves explicit undefined", () => {
    expect(normalizeSettingValue("theme", undefined)).toBeUndefined();
    expect(normalizeSettingValue("pasteMediaFetch", false)).toBe("off");
    expect(normalizeSettingValue("pasteMediaFetch", true)).toBe("all");
    expect(normalizeSettingValue("pasteMediaFetch", "ai-only")).toBe("ai-only");
    expect(normalizeSettingValue("theme", "dark")).toBe("dark");
  });

  it("creates, applies, and merges values without mutating inputs", () => {
    const initial = { theme: "dracula", pasteMediaFetch: true };
    const values = createSettingsValues(initial);
    expect(values.theme).toBe("dracula");
    expect(values.pasteMediaFetch).toBe("all");
    expect(initial.pasteMediaFetch).toBe(true);

    const changed = applySettingsChange(values, "accentColor", undefined);
    expect("accentColor" in changed).toBe(false);
    expect("accentColor" in values).toBe(true);
    expect(applySettingsChange(values, "pasteMediaFetch", false).pasteMediaFetch).toBe(
      "off",
    );

    const merged = mergeSettingsValues(values, { pasteMediaFetch: false });
    expect(merged.pasteMediaFetch).toBe("off");
    expect(merged.theme).toBe("dracula");
    expect(values.pasteMediaFetch).toBe("all");
    expect(mergeSettingsValues(values, { theme: "nord" }).theme).toBe("nord");
  });
});
