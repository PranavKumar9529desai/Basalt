import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { themes, themeMode } from "@workspace/theme/manifest";

vi.mock("../features/settings", () => ({
  useSetting: () => undefined,
  setSetting: vi.fn(),
  // The provider applies the contrast level alongside the theme attributes.
  applyContrastLevel: vi.fn(),
}));

function stubStorage() {
  const store: Record<string, string> = {};
  const stub = {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => {
      store[k] = v;
    },
    removeItem: (k: string) => {
      delete store[k];
    },
    clear: () => {
      for (const k of Object.keys(store)) delete store[k];
    },
  };
  Object.defineProperty(window, "localStorage", {
    value: stub,
    configurable: true,
  });
}

describe("themeMode manifest", () => {
  it("maps all theme ids to their declared mode", () => {
    expect(themes.length).toBeGreaterThanOrEqual(7);
    for (const t of themes) {
      expect(themeMode(t.id)).toBe(t.mode);
    }
  });

  it("falls back to dark for unknown ids", () => {
    expect(themeMode("no-such-theme")).toBe("dark");
  });
});

describe("<ThemeProvider />", () => {
  it("writes data-theme and data-theme-mode atomically on mount", async () => {
    // Provider resolves the initial id at module import, so the storage stub
    // must exist before the module evaluates — hence the dynamic import.
    stubStorage();
    vi.resetModules();
    const { ThemeProvider } = await import("./ThemeProvider");
    render(
      <ThemeProvider>
        <div />
      </ThemeProvider>,
    );
    // Assert the invariant — both attributes land and mode matches the id —
    // not a specific id.
    const id = document.documentElement.getAttribute("data-theme")!;
    expect(id).toBeTruthy();
    expect(document.documentElement.dataset.themeMode).toBe(themeMode(id));
  });
});
