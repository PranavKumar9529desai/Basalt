// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import type { SettingsClient } from "../app/SettingsClient";
import { startThemeSync } from "./themeSync";

describe("startThemeSync", () => {
  beforeEach(() => {
    document.documentElement.removeAttribute("data-theme");
  });

  it("applies the active theme at startup and syncs subsequent settings changes", () => {
    let values: Record<string, unknown> = { theme: "dark", themeContrast: 0 };
    const listenerRef: {
      current: ((payload: { key: string }) => void) | null;
    } = { current: null };
    const settings = {
      getAll: () => values,
      onChanged: (listener: (payload: { key: string }) => void) => {
        listenerRef.current = listener;
        return () => {
          listenerRef.current = null;
        };
      },
    } as unknown as SettingsClient;

    const stop = startThemeSync(settings);
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");

    values = { theme: "light", themeContrast: 0 };
    listenerRef.current?.({ key: "theme" });
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");

    stop();
    expect(listenerRef.current).toBeNull();
  });
});
