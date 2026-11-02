import { act, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AppearanceEffects } from "./appearance-effects";
import { useSettingsStore } from "./settings-data";

const FONT_KEYS = ["--sat-font-sans", "--sat-font-prose", "--sat-font-mono"];
const originalValues = useSettingsStore.getState().values;

function setFontValues(values: Record<string, string>) {
  useSettingsStore.setState((state) => ({
    values: { ...state.values, ...values },
  }));
}

describe("AppearanceEffects font roles", () => {
  afterEach(() => {
    useSettingsStore.setState({ values: originalValues });
    for (const property of FONT_KEYS) {
      document.documentElement.style.removeProperty(property);
    }
  });

  it("applies and clears each font override independently", () => {
    setFontValues({
      fontFamily: "",
      textFontFamily: "",
      monospaceFontFamily: "",
    });
    const { unmount } = render(<AppearanceEffects />);
    const style = document.documentElement.style;

    act(() => setFontValues({ fontFamily: "Interface Family" }));
    expect(style.getPropertyValue("--sat-font-sans")).toBe("Interface Family");
    expect(style.getPropertyValue("--sat-font-prose")).toBe("");
    expect(style.getPropertyValue("--sat-font-mono")).toBe("");

    act(() => setFontValues({ textFontFamily: "Text Family" }));
    expect(style.getPropertyValue("--sat-font-sans")).toBe("Interface Family");
    expect(style.getPropertyValue("--sat-font-prose")).toBe("Text Family");
    expect(style.getPropertyValue("--sat-font-mono")).toBe("");

    act(() => setFontValues({ monospaceFontFamily: "Mono Family" }));
    expect(style.getPropertyValue("--sat-font-sans")).toBe("Interface Family");
    expect(style.getPropertyValue("--sat-font-prose")).toBe("Text Family");
    expect(style.getPropertyValue("--sat-font-mono")).toBe("Mono Family");

    act(() => setFontValues({ textFontFamily: "" }));
    expect(style.getPropertyValue("--sat-font-sans")).toBe("Interface Family");
    expect(style.getPropertyValue("--sat-font-prose")).toBe("");
    expect(style.getPropertyValue("--sat-font-mono")).toBe("Mono Family");

    unmount();
  });
});
