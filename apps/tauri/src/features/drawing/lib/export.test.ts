import { afterEach, describe, expect, it } from "vitest";
import { detectTheme, exportAppState } from "./export";

describe("detectTheme", () => {
  afterEach(() => {
    delete document.documentElement.dataset.themeMode;
  });

  it("returns dark by default when dataset.themeMode is unset", () => {
    expect(detectTheme()).toBe("dark");
  });

  it("returns light when dataset.themeMode is light", () => {
    document.documentElement.dataset.themeMode = "light";
    expect(detectTheme()).toBe("light");
  });

  it("returns dark when dataset.themeMode is dark", () => {
    document.documentElement.dataset.themeMode = "dark";
    expect(detectTheme()).toBe("dark");
  });
});

describe("exportAppState", () => {
  afterEach(() => {
    delete document.documentElement.dataset.themeMode;
  });

  it("defaults exportWithDarkMode to true in dark mode", () => {
    document.documentElement.dataset.themeMode = "dark";
    const state = exportAppState(undefined, "none");
    expect(state.exportWithDarkMode).toBe(true);
    expect(state.theme).toBe("dark");
    expect(state.exportBackground).toBe(false);
  });

  it("defaults exportWithDarkMode to false in light mode", () => {
    document.documentElement.dataset.themeMode = "light";
    const state = exportAppState(undefined, "none");
    expect(state.exportWithDarkMode).toBe(false);
    expect(state.theme).toBe("light");
    expect(state.exportBackground).toBe(false);
  });

  it("respects explicitly passed appState.theme", () => {
    document.documentElement.dataset.themeMode = "dark";
    const state = exportAppState({ theme: "light" }, "none");
    expect(state.exportWithDarkMode).toBe(false);
    expect(state.theme).toBe("light");
  });

  it("prioritizes overrideTheme over appState.theme", () => {
    document.documentElement.dataset.themeMode = "light";
    const state = exportAppState({ theme: "light" }, "none", "dark");
    expect(state.exportWithDarkMode).toBe(true);
    expect(state.theme).toBe("dark");
  });
});
