import { afterEach, describe, expect, it } from "vitest";
import { APPEARANCE_SPECS } from "./specs/appearance";
import { initSettings, useSettingsStore } from "./settings-data";

describe("appearance font settings", () => {
  const originalValues = useSettingsStore.getState().values;

  afterEach(() => {
    useSettingsStore.setState({ values: originalValues });
  });

  it("keeps saved interface fonts and defaults the added font roles", () => {
    initSettings({ fontFamily: "Legacy Interface Family" });

    const values = useSettingsStore.getState().values;
    expect(values.fontFamily).toBe("Legacy Interface Family");
    expect(values.textFontFamily).toBe("");
    expect(values.monospaceFontFamily).toBe("");

    expect(
      APPEARANCE_SPECS.filter((spec) => spec.type === "font").map(
        ({ key, name }) => [key, name],
      ),
    ).toEqual([
      ["fontFamily", "Interface font"],
      ["textFontFamily", "Text font"],
      ["monospaceFontFamily", "Monospace font"],
    ]);
  });
});
