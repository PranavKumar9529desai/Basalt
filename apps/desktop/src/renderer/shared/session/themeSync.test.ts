// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { useSettingsStore } from "../../features/settings";
import { startThemeSync } from "./themeSync";

describe("startThemeSync", () => {
  beforeEach(() => {
    document.documentElement.removeAttribute("data-theme");
    useSettingsStore.setState({ values: { theme: "dark", themeContrast: 0 } });
  });

  it("applies the active theme at startup and syncs subsequent store changes", () => {
    const stop = startThemeSync();
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");

    useSettingsStore.getState().set("theme", "light");
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");

    stop();
  });
});
