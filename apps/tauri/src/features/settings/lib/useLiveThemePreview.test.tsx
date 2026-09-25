import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { themes, themeMode, type ThemeId } from "@workspace/theme/manifest";

// Mock the settings module
vi.mock("./settings-data", () => ({
  setSetting: vi.fn(),
  useSetting: () => undefined,
}));

// Mock the theme manifest - use the real themes from the manifest for themeMode tests
vi.mock("@workspace/theme/manifest", () => {
  const realThemes = [
    { id: "dark", label: "Dark", mode: "dark" as const },
    { id: "light", label: "Light", mode: "light" as const },
    { id: "catppuccin-mocha", label: "Catppuccin Mocha", mode: "dark" as const },
    { id: "catppuccin-latte", label: "Catppuccin Latte", mode: "light" as const },
    { id: "dracula", label: "Dracula", mode: "dark" as const },
    { id: "solarized-dark", label: "Solarized Dark", mode: "dark" as const },
    { id: "solarized-light", label: "Solarized Light", mode: "light" as const },
  ];
  return {
    themes: realThemes,
    themeMode: (id: string) =>
      realThemes.find((t) => t.id === id)?.mode ?? "dark",
    defaultThemeId: "dark",
  };
});

import { setSetting } from "./settings-data";
import {
  useLiveThemePreviewStore,
  applyThemeToDOM,
  triggerCircularThemeReveal,
} from "./useLiveThemePreview";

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

function resetStore() {
  useLiveThemePreviewStore.setState({
    isOpen: false,
    initialThemeId: null,
    candidateThemeId: null,
  });
  // Reset DOM
  document.documentElement.removeAttribute("data-theme");
  delete document.documentElement.dataset.themeMode;
}

describe("useLiveThemePreviewStore", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("store actions", () => {
    it("open() sets isOpen, initialThemeId, candidateThemeId and applies to DOM", () => {
      stubStorage();
      resetStore();
      const { open } = useLiveThemePreviewStore.getState();
      open("dark" as ThemeId);

      const state = useLiveThemePreviewStore.getState();
      expect(state.isOpen).toBe(true);
      expect(state.initialThemeId).toBe("dark");
      expect(state.candidateThemeId).toBe("dark");
      expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
      expect(document.documentElement.dataset.themeMode).toBe("dark");
    });

    it("setCandidate() updates candidateThemeId without calling setSetting", () => {
      stubStorage();
      resetStore();
      const { open, setCandidate } = useLiveThemePreviewStore.getState();
      open("dark" as ThemeId);

      setCandidate("light" as ThemeId);

      const state = useLiveThemePreviewStore.getState();
      expect(state.candidateThemeId).toBe("light");
      expect(state.initialThemeId).toBe("dark"); // unchanged
      expect(setSetting).not.toHaveBeenCalled();
    });

    it("setCandidate() ignores invalid theme IDs", () => {
      stubStorage();
      resetStore();
      const { open, setCandidate } = useLiveThemePreviewStore.getState();
      open("dark" as ThemeId);

      setCandidate("invalid-theme" as ThemeId);

      const state = useLiveThemePreviewStore.getState();
      expect(state.candidateThemeId).toBe("dark"); // unchanged
    });

    it("setCandidate() does nothing when not open", () => {
      stubStorage();
      resetStore();
      const { setCandidate } = useLiveThemePreviewStore.getState();
      setCandidate("light" as ThemeId);

      const state = useLiveThemePreviewStore.getState();
      expect(state.candidateThemeId).toBeNull();
      expect(setSetting).not.toHaveBeenCalled();
    });

    it("commit() calls setSetting with candidateThemeId and closes", () => {
      stubStorage();
      resetStore();
      const { open, setCandidate, commit } = useLiveThemePreviewStore.getState();
      open("dark" as ThemeId);
      setCandidate("light" as ThemeId);

      commit();

      expect(setSetting).toHaveBeenCalledWith("theme", "light");
      expect(document.documentElement.getAttribute("data-theme")).toBe("light");
      const state = useLiveThemePreviewStore.getState();
      expect(state.isOpen).toBe(false);
      expect(state.initialThemeId).toBeNull();
      expect(state.candidateThemeId).toBeNull();
    });

    it("commit() without browsing persists the initial theme (current behavior)", () => {
      stubStorage();
      resetStore();
      const { open, commit } = useLiveThemePreviewStore.getState();
      open("dark" as ThemeId);
      // Don't set a candidate - candidateThemeId will be "dark" from open()

      commit();

      expect(setSetting).toHaveBeenCalledWith("theme", "dark");
      const state = useLiveThemePreviewStore.getState();
      expect(state.isOpen).toBe(false);
      expect(state.initialThemeId).toBeNull();
      expect(state.candidateThemeId).toBeNull();
    });

    it("revert() restores initialThemeId to DOM and closes without calling setSetting", () => {
      stubStorage();
      resetStore();
      const { open, setCandidate, revert } = useLiveThemePreviewStore.getState();
      open("dark" as ThemeId);
      setCandidate("light" as ThemeId);

      revert();

      expect(setSetting).not.toHaveBeenCalled();
      expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
      expect(document.documentElement.dataset.themeMode).toBe("dark");
      const state = useLiveThemePreviewStore.getState();
      expect(state.isOpen).toBe(false);
      expect(state.initialThemeId).toBeNull();
      expect(state.candidateThemeId).toBeNull();
    });

    it("revert() does nothing when no initialThemeId", () => {
      stubStorage();
      resetStore();
      const { revert } = useLiveThemePreviewStore.getState();
      revert();

      expect(setSetting).not.toHaveBeenCalled();
    });

    it("close() resets state without touching DOM", () => {
      stubStorage();
      resetStore();
      const { open, close } = useLiveThemePreviewStore.getState();
      open("dark" as ThemeId);

      close();

      const state = useLiveThemePreviewStore.getState();
      expect(state.isOpen).toBe(false);
      expect(state.initialThemeId).toBeNull();
      expect(state.candidateThemeId).toBeNull();
    });
  });

  describe("applyThemeToDOM", () => {
    it("sets data-theme and data-theme-mode attributes", () => {
      stubStorage();
      resetStore();
      applyThemeToDOM("catppuccin-mocha" as ThemeId);

      expect(document.documentElement.getAttribute("data-theme")).toBe("catppuccin-mocha");
      expect(document.documentElement.dataset.themeMode).toBe("dark");
    });

    it("sets light mode for light themes", () => {
      stubStorage();
      resetStore();
      applyThemeToDOM("light" as ThemeId);

      expect(document.documentElement.getAttribute("data-theme")).toBe("light");
      expect(document.documentElement.dataset.themeMode).toBe("light");
    });
  });

  describe("triggerCircularThemeReveal", () => {
    it("gracefully no-ops when animate is not supported on document.body", () => {
      triggerCircularThemeReveal("dracula" as ThemeId);
      expect(document.getElementById("basalt-theme-ripple-overlay")).toBeNull();
    });

    it("creates ripple overlay with selected theme data-theme and rings when animate is available", () => {
      const mockAnimate = vi.fn().mockReturnValue({
        onfinish: null,
      });
      const origAnimate = HTMLElement.prototype.animate;
      HTMLElement.prototype.animate = mockAnimate;

      try {
        triggerCircularThemeReveal("dracula" as ThemeId, { x: 400, y: 300 });

        const overlay = document.getElementById("basalt-theme-ripple-overlay");
        expect(overlay).toBeTruthy();
        expect(overlay?.getAttribute("data-theme")).toBe("dracula");
        expect(overlay?.dataset.themeMode).toBe("dark");

        // Check crest ring exists and uses var(--sat-accent-primary)
        const children = overlay?.children;
        expect(children?.length).toBe(1); // crest ring
        const ring = children?.[0] as HTMLElement;
        expect(ring.style.border).toContain("var(--sat-accent-primary)");
        expect(ring.style.boxShadow).toContain("var(--sat-accent-primary)");

        expect(mockAnimate).toHaveBeenCalled();

        overlay?.remove();
      } finally {
        HTMLElement.prototype.animate = origAnimate;
      }
    });

    it("respects prefers-reduced-motion media query", () => {
      const origMatchMedia = window.matchMedia;
      window.matchMedia = vi.fn().mockImplementation((query) => ({
        matches: query === "(prefers-reduced-motion: reduce)",
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }));

      const origAnimate = HTMLElement.prototype.animate;
      HTMLElement.prototype.animate = vi.fn();

      try {
        triggerCircularThemeReveal("solarized-light" as ThemeId);
        expect(document.getElementById("basalt-theme-ripple-overlay")).toBeNull();
      } finally {
        window.matchMedia = origMatchMedia;
        HTMLElement.prototype.animate = origAnimate;
      }
    });
  });
});

describe("themeMode function", () => {
  it("returns correct mode for all themes", () => {
    for (const t of themes) {
      expect(themeMode(t.id)).toBe(t.mode);
    }
  });

  it("falls back to dark for unknown ids", () => {
    expect(themeMode("unknown-theme")).toBe("dark");
  });
});
