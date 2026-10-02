import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { themes, themeMode, type ThemeId } from "@workspace/theme/manifest";

// Mock the settings module
vi.mock("./settings-data", () => ({
  setSetting: vi.fn(),
  getSetting: vi
    .fn()
    .mockImplementation((key: string) =>
      key === "themeTransitionShape" ? "circle" : "",
    ),
  useSetting: () => undefined,
}));

// Mock the theme manifest - use the real themes from the manifest for themeMode tests
vi.mock("@workspace/theme/manifest", () => {
  const realThemes = [
    { id: "dark", label: "Dark", mode: "dark" as const },
    { id: "light", label: "Light", mode: "light" as const },
    {
      id: "catppuccin-mocha",
      label: "Catppuccin Mocha",
      mode: "dark" as const,
    },
    {
      id: "catppuccin-latte",
      label: "Catppuccin Latte",
      mode: "light" as const,
    },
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

import { setSetting, getSetting } from "./settings-data";
import {
  useLiveThemePreviewStore,
  applyThemeToDOM,
  triggerCircularThemeReveal,
  getThemeTransitionClipPaths,
  THEME_TRANSITION_DURATION_MS,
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
      const { open, setCandidate, commit } =
        useLiveThemePreviewStore.getState();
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

    it("commit() clones root and runs geometric reveal animation when animate is supported", () => {
      stubStorage();
      resetStore();

      const root = document.createElement("div");
      root.id = "root";
      document.body.appendChild(root);

      const mockAnimate = vi.fn().mockReturnValue({
        onfinish: null,
      });
      const origAnimate = HTMLElement.prototype.animate;
      HTMLElement.prototype.animate = mockAnimate;

      try {
        const { open, setCandidate, commit } =
          useLiveThemePreviewStore.getState();
        open("dark" as ThemeId);
        setCandidate("catppuccin-mocha" as ThemeId);

        commit({ x: 200, y: 150 });

        const clone = document.getElementById("basalt-theme-reveal-clone");
        expect(clone).toBeTruthy();
        expect(clone?.getAttribute("data-theme")).toBe("catppuccin-mocha");
        expect(mockAnimate).toHaveBeenCalled();

        // Complete animation
        const animResult = mockAnimate.mock.results[0]?.value;
        if (animResult && typeof animResult.onfinish === "function") {
          animResult.onfinish();
        }

        expect(setSetting).toHaveBeenCalledWith("theme", "catppuccin-mocha");
        expect(document.getElementById("basalt-theme-reveal-clone")).toBeNull();
      } finally {
        HTMLElement.prototype.animate = origAnimate;
        root.remove();
      }
    });

    it("commit() uses linear easing and star polygon when themeTransitionShape is star", () => {
      stubStorage();
      resetStore();
      vi.mocked(getSetting).mockImplementation((key: string) =>
        key === "themeTransitionShape" ? "star" : "",
      );

      const root = document.createElement("div");
      root.id = "root";
      document.body.appendChild(root);

      const mockAnimate = vi.fn().mockReturnValue({
        onfinish: null,
      });
      const origAnimate = HTMLElement.prototype.animate;
      HTMLElement.prototype.animate = mockAnimate;

      try {
        const { open, setCandidate, commit } =
          useLiveThemePreviewStore.getState();
        open("dark" as ThemeId);
        setCandidate("solarized-dark" as ThemeId);

        commit({ x: 300, y: 200 });

        expect(mockAnimate).toHaveBeenCalledWith(
          expect.arrayContaining([
            expect.objectContaining({
              clipPath: expect.stringContaining("polygon("),
            }),
          ]),
          expect.objectContaining({
            easing: "linear",
            duration: THEME_TRANSITION_DURATION_MS,
          }),
        );
      } finally {
        HTMLElement.prototype.animate = origAnimate;
        root.remove();
        vi.mocked(getSetting).mockImplementation((key: string) =>
          key === "themeTransitionShape" ? "circle" : "",
        );
      }
    });

    it("revert() restores initialThemeId to DOM and closes without calling setSetting", () => {
      stubStorage();
      resetStore();
      const { open, setCandidate, revert } =
        useLiveThemePreviewStore.getState();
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

      expect(document.documentElement.getAttribute("data-theme")).toBe(
        "catppuccin-mocha",
      );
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

        // Check multi-tier ripple elements exist and use var(--sat-accent-primary)
        const children = overlay?.children;
        expect(children?.length).toBe(3); // primary ring, harmonic echo ring, epicenter flare
        const primaryRing = children?.[0] as HTMLElement;
        expect(primaryRing.style.border).toContain("var(--sat-accent-primary)");
        expect(primaryRing.style.boxShadow).toContain(
          "var(--sat-accent-primary)",
        );

        const echoRing = children?.[1] as HTMLElement;
        expect(echoRing.style.border).toContain("var(--sat-accent-primary)");
        expect(echoRing.style.boxShadow).toContain("var(--sat-accent-primary)");

        const flare = children?.[2] as HTMLElement;
        expect(flare.style.background).toContain("var(--sat-accent-primary)");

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
        expect(
          document.getElementById("basalt-theme-ripple-overlay"),
        ).toBeNull();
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

describe("getThemeTransitionClipPaths", () => {
  const cx = 500;
  const cy = 300;
  const maxRadius = 800;
  const vw = 1000;
  const vh = 600;

  it("generates circle clip paths", () => {
    const [start, end] = getThemeTransitionClipPaths(
      "circle",
      cx,
      cy,
      maxRadius,
      vw,
      vh,
    );
    expect(start).toMatch(/^circle\(0% at \d+(\.\d+)?% \d+(\.\d+)?%\)$/);
    expect(end).toMatch(
      /^circle\(\d+(\.\d+)?% at \d+(\.\d+)?% \d+(\.\d+)?%\)$/,
    );
  });

  it("generates square clip paths with 4 vertices", () => {
    const [start, end] = getThemeTransitionClipPaths(
      "square",
      cx,
      cy,
      maxRadius,
      vw,
      vh,
    );
    expect(start.startsWith("polygon(")).toBe(true);
    expect(end.startsWith("polygon(")).toBe(true);
    const endVerts = end.slice("polygon(".length, -1).split(", ");
    expect(endVerts).toHaveLength(4);
  });

  it("generates triangle clip paths with 3 vertices", () => {
    const [start, end] = getThemeTransitionClipPaths(
      "triangle",
      cx,
      cy,
      maxRadius,
      vw,
      vh,
    );
    expect(start.startsWith("polygon(")).toBe(true);
    expect(end.startsWith("polygon(")).toBe(true);
    const endVerts = end.slice("polygon(".length, -1).split(", ");
    expect(endVerts).toHaveLength(3);
  });

  it("generates diamond clip paths with 4 vertices", () => {
    const [start, end] = getThemeTransitionClipPaths(
      "diamond",
      cx,
      cy,
      maxRadius,
      vw,
      vh,
    );
    expect(start.startsWith("polygon(")).toBe(true);
    expect(end.startsWith("polygon(")).toBe(true);
    const endVerts = end.slice("polygon(".length, -1).split(", ");
    expect(endVerts).toHaveLength(4);
  });

  it("generates hexagon clip paths with 6 vertices", () => {
    const [start, end] = getThemeTransitionClipPaths(
      "hexagon",
      cx,
      cy,
      maxRadius,
      vw,
      vh,
    );
    expect(start.startsWith("polygon(")).toBe(true);
    expect(end.startsWith("polygon(")).toBe(true);
    const endVerts = end.slice("polygon(".length, -1).split(", ");
    expect(endVerts).toHaveLength(6);
  });

  it("generates star clip paths with 10 vertices", () => {
    const [start, end] = getThemeTransitionClipPaths(
      "star",
      cx,
      cy,
      maxRadius,
      vw,
      vh,
    );
    expect(start.startsWith("polygon(")).toBe(true);
    expect(end.startsWith("polygon(")).toBe(true);
    const startVerts = start.slice("polygon(".length, -1).split(", ");
    const endVerts = end.slice("polygon(".length, -1).split(", ");
    expect(startVerts).toHaveLength(10);
    expect(endVerts).toHaveLength(10);
  });

  it("generates rectangle clip paths with 4 vertices", () => {
    const [start, end] = getThemeTransitionClipPaths(
      "rectangle",
      cx,
      cy,
      maxRadius,
      vw,
      vh,
    );
    expect(start.startsWith("polygon(")).toBe(true);
    expect(end.startsWith("polygon(")).toBe(true);
    const endVerts = end.slice("polygon(".length, -1).split(", ");
    expect(endVerts).toHaveLength(4);
  });

  it("falls back to circle for unknown shapes", () => {
    const [start, end] = getThemeTransitionClipPaths(
      "nonexistent-shape" as any,
      cx,
      cy,
      maxRadius,
      vw,
      vh,
    );
    expect(start).toMatch(/^circle\(0% at /);
    expect(end).toMatch(/^circle\(/);
  });
});
