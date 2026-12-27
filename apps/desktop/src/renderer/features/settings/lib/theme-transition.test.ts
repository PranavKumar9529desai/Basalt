import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ThemeId } from "@workspace/theme/manifest";

vi.mock("@workspace/theme/manifest", () => {
  const themes = [
    { id: "dark" },
    { id: "light" },
    { id: "catppuccin-mocha" },
  ];
  return {
    themes,
    themeMode: (id: string) => (id === "light" ? "light" : "dark"),
  };
});

import { createLiveThemePreviewStore } from "./liveThemePreviewCore";
import {
  applyThemeToDOM,
  THEME_PICKER_MODAL_ID,
  getThemeTransitionClipPaths,
  runThemeTransition,
  THEME_TRANSITION_DURATION_MS,
  triggerCircularThemeReveal,
} from "./theme-transition";
const setSetting = vi.fn();
let transitionShape = "circle";
const useLiveThemePreviewStore = createLiveThemePreviewStore({
  effects: {
    applyTheme: (themeId) => applyThemeToDOM(themeId),
    runTransition: (themeId, shape, origin, onComplete) =>
      runThemeTransition(themeId, shape, origin, onComplete),
    refreshEditorCaches: () => {},
  },
  getTransitionShape: () => transitionShape as never,
  setTheme: (themeId) => setSetting("theme", themeId),
});

type TestViewTransitionDoc = Omit<Document, "startViewTransition"> & {
  startViewTransition?: ((callback: () => Promise<void> | void) => {
    ready?: Promise<void>;
    finished?: Promise<void>;
  }) | undefined;
};

function resetStore() {
  useLiveThemePreviewStore.setState({
    isOpen: false,
    initialThemeId: null,
    candidateThemeId: null,
  });
  document.documentElement.removeAttribute("data-theme");
  delete (document.documentElement.dataset as Record<string, string | undefined>).themeMode;
}

function appendRoot() {
  const root = document.createElement("div");
  root.id = "root";
  document.body.appendChild(root);
  return root;
}

describe("theme transition", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetStore();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.getElementById("basalt-theme-reveal-clone")?.remove();
    document.getElementById("basalt-theme-ripple-overlay")?.remove();
  });

  it("applies theme and mode attributes to the document element", () => {
    applyThemeToDOM("catppuccin-mocha" as ThemeId);

    expect(document.documentElement.getAttribute("data-theme")).toBe(
      "catppuccin-mocha",
    );
    expect(document.documentElement.dataset.themeMode).toBe("dark");

    applyThemeToDOM("light" as ThemeId);
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(document.documentElement.dataset.themeMode).toBe("light");
  });

  it("commits the theme directly without clip-path view transitions, DOM cloning, or circular ripple", () => {
    const root = appendRoot();
    const modal = document.createElement("div");
    modal.id = THEME_PICKER_MODAL_ID;
    root.appendChild(modal);

    const startViewTransitionSpy = vi.fn();
    const testDoc = document as unknown as TestViewTransitionDoc;
    testDoc.startViewTransition = startViewTransitionSpy;

    try {
      const { open, setCandidate, commit } =
        useLiveThemePreviewStore.getState();
      open("dark" as ThemeId);
      setCandidate("catppuccin-mocha" as ThemeId);

      commit({ x: 200, y: 150 });

      expect(startViewTransitionSpy).not.toHaveBeenCalled();
      expect(document.getElementById("basalt-theme-reveal-clone")).toBeNull();
      expect(document.getElementById("basalt-theme-ripple-overlay")).toBeNull();
      expect(useLiveThemePreviewStore.getState().isOpen).toBe(false);
      expect(setSetting).toHaveBeenCalledWith("theme", "catppuccin-mocha");
      expect(document.documentElement.getAttribute("data-theme")).toBe(
        "catppuccin-mocha",
      );
    } finally {
      testDoc.startViewTransition = undefined;
      root.remove();
    }
  });

  it("runThemeTransition delegates to document.startViewTransition and animates root when supported", async () => {
    const root = appendRoot();
    const modal = document.createElement("div");
    modal.id = THEME_PICKER_MODAL_ID;
    root.appendChild(modal);

    const { promise: readyPromise, resolve: transitionReadyResolve } =
      Promise.withResolvers<void>();
    const startViewTransitionSpy = vi.fn((cb: () => void) => {
      cb();
      return {
        ready: readyPromise,
        finished: Promise.resolve(),
      };
    });
    const testDoc = document as unknown as TestViewTransitionDoc;
    testDoc.startViewTransition = startViewTransitionSpy;
    const mockAnimate = vi.fn().mockReturnValue({ onfinish: null });
    const originalAnimate = document.documentElement.animate;
    document.documentElement.animate = mockAnimate;
    const onComplete = vi.fn();

    try {
      runThemeTransition("catppuccin-mocha" as ThemeId, "circle", { x: 200, y: 150 }, onComplete);

      expect(startViewTransitionSpy).toHaveBeenCalled();
      expect(onComplete).toHaveBeenCalledTimes(1);
      expect(document.getElementById("basalt-theme-reveal-clone")).toBeNull();

      transitionReadyResolve();
      await readyPromise;

      expect(mockAnimate).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            clipPath: expect.stringContaining("circle("),
          }),
        ]),
        expect.objectContaining({
          duration: THEME_TRANSITION_DURATION_MS,
          pseudoElement: "::view-transition-new(root)",
        }),
      );
    } finally {
      testDoc.startViewTransition = undefined;
      document.documentElement.animate = originalAnimate;
      root.remove();
    }
  });

  it("runThemeTransition uses linear easing when native view transition selects the star reveal shape", async () => {
    const root = appendRoot();

    const { promise: readyPromise, resolve: transitionReadyResolve } =
      Promise.withResolvers<void>();
    const startViewTransitionSpy = vi.fn((cb: () => void) => {
      cb();
      return {
        ready: readyPromise,
        finished: Promise.resolve(),
      };
    });
    const testDoc = document as unknown as TestViewTransitionDoc;
    testDoc.startViewTransition = startViewTransitionSpy;
    const mockAnimate = vi.fn().mockReturnValue({ onfinish: null });
    const originalAnimate = document.documentElement.animate;
    document.documentElement.animate = mockAnimate;
    const onComplete = vi.fn();

    try {
      runThemeTransition("dark" as ThemeId, "star", { x: 300, y: 200 }, onComplete);

      expect(startViewTransitionSpy).toHaveBeenCalled();
      transitionReadyResolve();
      await readyPromise;

      expect(mockAnimate).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            clipPath: expect.stringContaining("polygon("),
          }),
        ]),
        expect.objectContaining({
          easing: "linear",
          duration: THEME_TRANSITION_DURATION_MS,
          pseudoElement: "::view-transition-new(root)",
        }),
      );
    } finally {
      testDoc.startViewTransition = undefined;
      document.documentElement.animate = originalAnimate;
      root.remove();
    }
  });

  it("completes synchronously when reduced motion is enabled", () => {
    const root = appendRoot();
    const originalMatchMedia = window.matchMedia;
    const originalAnimate = HTMLElement.prototype.animate;
    const complete = vi.fn();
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
    HTMLElement.prototype.animate = vi.fn();

    try {
      runThemeTransition("dark" as ThemeId, "circle", undefined, complete);
      expect(complete).toHaveBeenCalledOnce();
      expect(document.getElementById("basalt-theme-reveal-clone")).toBeNull();
    } finally {
      window.matchMedia = originalMatchMedia;
      HTMLElement.prototype.animate = originalAnimate;
      root.remove();
    }
  });

  it("completes synchronously when setting up startViewTransition throws", () => {
    const root = appendRoot();
    const testDoc = document as TestViewTransitionDoc;
    testDoc.startViewTransition = vi.fn(() => {
      throw new Error("startViewTransition rejected");
    });
    const complete = vi.fn();
    try {
      runThemeTransition("dark" as ThemeId, "circle", undefined, complete);
      expect(complete).toHaveBeenCalledOnce();
      expect(document.getElementById("basalt-theme-reveal-clone")).toBeNull();
    } finally {
      delete testDoc.startViewTransition;
      root.remove();
    }
  });

  describe("triggerCircularThemeReveal", () => {
    it("gracefully no-ops when animate is not supported on document.body", () => {
      triggerCircularThemeReveal("dracula" as ThemeId);
      expect(document.getElementById("basalt-theme-ripple-overlay")).toBeNull();
    });

    it("creates a themed ripple overlay with rings when animate is available", () => {
      const mockAnimate = vi.fn().mockReturnValue({ onfinish: null });
      const originalAnimate = HTMLElement.prototype.animate;
      HTMLElement.prototype.animate = mockAnimate;

      try {
        triggerCircularThemeReveal("dracula" as ThemeId, { x: 400, y: 300 });

        const overlay = document.getElementById("basalt-theme-ripple-overlay");
        expect(overlay).toBeTruthy();
        expect(overlay?.getAttribute("data-theme")).toBe("dracula");
        expect(overlay?.dataset.themeMode).toBe("dark");
        expect(overlay?.children).toHaveLength(3);

        const primaryRing = overlay?.children[0] as HTMLElement;
        expect(primaryRing.style.border).toContain("var(--sat-accent-primary)");
        expect(primaryRing.style.boxShadow).toContain(
          "var(--sat-accent-primary)",
        );

        const echoRing = overlay?.children[1] as HTMLElement;
        expect(echoRing.style.border).toContain("var(--sat-accent-primary)");
        expect(echoRing.style.boxShadow).toContain("var(--sat-accent-primary)");

        const flare = overlay?.children[2] as HTMLElement;
        expect(flare.style.background).toContain("var(--sat-accent-primary)");
        expect(mockAnimate).toHaveBeenCalled();
        overlay?.remove();
      } finally {
        HTMLElement.prototype.animate = originalAnimate;
      }
    });

    it("respects prefers-reduced-motion", () => {
      const originalMatchMedia = window.matchMedia;
      const originalAnimate = HTMLElement.prototype.animate;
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
      HTMLElement.prototype.animate = vi.fn();

      try {
        triggerCircularThemeReveal("solarized-light" as ThemeId);
        expect(
          document.getElementById("basalt-theme-ripple-overlay"),
        ).toBeNull();
      } finally {
        window.matchMedia = originalMatchMedia;
        HTMLElement.prototype.animate = originalAnimate;
      }
    });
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

  it.each([
    ["square", 4],
    ["triangle", 3],
    ["diamond", 4],
    ["hexagon", 6],
    ["rectangle", 4],
  ] as const)("generates %s clip paths with %i vertices", (shape, count) => {
    const [start, end] = getThemeTransitionClipPaths(
      shape,
      cx,
      cy,
      maxRadius,
      vw,
      vh,
    );
    expect(start.startsWith("polygon(")).toBe(true);
    expect(end.startsWith("polygon(")).toBe(true);
    expect(end.slice("polygon(".length, -1).split(", ")).toHaveLength(count);
  });

  it("generates a star clip path with 10 vertices in each polygon", () => {
    const [start, end] = getThemeTransitionClipPaths(
      "star",
      cx,
      cy,
      maxRadius,
      vw,
      vh,
    );
    expect(start.slice("polygon(".length, -1).split(", ")).toHaveLength(10);
    expect(end.slice("polygon(".length, -1).split(", ")).toHaveLength(10);
  });

  it("falls back to circle for unknown shapes", () => {
    const [start, end] = getThemeTransitionClipPaths(
      "nonexistent-shape" as never,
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
