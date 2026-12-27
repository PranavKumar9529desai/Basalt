// @vitest-environment jsdom
import { themes } from "@workspace/theme/manifest";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  mountThemeDock,
  THEME_DOCK_HOVER_INTENT_MS,
} from "./ThemeDock.native";
import { mountThemeSpecimenGrid } from "./ThemeSpecimenGrid.native";
import {
  deriveThemeSpecimenColors,
  orderThemesByPolarity,
  themeSwatchSlices,
} from "./themeSwatch";

beforeAll(() => {
  if (typeof Element.prototype.scrollIntoView !== "function") {
    Element.prototype.scrollIntoView = () => {};
  }
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("themeSwatch helpers", () => {
  it("orders dark themes (Basalt first, standard darks, OLED darks) before light themes (Alabaster first)", () => {
    const { dark, light, ordered } = orderThemesByPolarity(themes);

    expect(dark[0]?.id).toBe("dark");
    const firstOledIdx = dark.findIndex(
      (t) => t.seed?.surfaceProfile === "oled",
    );
    const lastNonOledIdx = dark.reduce(
      (last, t, idx) => (t.seed?.surfaceProfile !== "oled" ? idx : last),
      -1,
    );
    expect(firstOledIdx).toBeGreaterThan(lastNonOledIdx);

    expect(light.map((t) => t.id)).toEqual(["light", "paper", "stone", "ink"]);
    expect(ordered).toEqual([...dark, ...light]);
    expect(ordered).toHaveLength(themes.length);
  });

  it("preserves unknown extra themes cleanly without dropping them", () => {
    const extraDark = {
      id: "custom-dark" as never,
      label: "Custom Dark",
      mode: "dark" as const,
    };
    const extraLight = {
      id: "custom-light" as never,
      label: "Custom Light",
      mode: "light" as const,
    };
    const { dark, light, ordered } = orderThemesByPolarity([
      extraLight,
      ...themes,
      extraDark,
    ]);
    expect(dark.some((t) => t.id === extraDark.id)).toBe(true);
    expect(light.some((t) => t.id === extraLight.id)).toBe(true);
    expect(ordered).toHaveLength(themes.length + 2);
  });

  it("derives OKLCH specimen colors reflecting OLED chrome, surface shifts, chroma lift, and syntaxWarmth", () => {
    const basalt = themes.find((t) => t.id === "dark")!;
    const amoled = themes.find((t) => t.id === "amoled")!;
    const slate = themes.find((t) => t.id === "slate")!;
    const espresso = themes.find((t) => t.id === "espresso")!;
    const light = themes.find((t) => t.id === "light")!;
    const paper = themes.find((t) => t.id === "paper")!;
    const stone = themes.find((t) => t.id === "stone")!;
    const ink = themes.find((t) => t.id === "ink")!;

    expect(deriveThemeSpecimenColors(amoled).chrome).toContain("oklch(0 ");
    expect(deriveThemeSpecimenColors(basalt).chrome).toContain("oklch(0.155 ");
    expect(deriveThemeSpecimenColors(espresso).canvas).toContain("oklch(0.185 ");
    expect(deriveThemeSpecimenColors(paper).canvas).toContain("oklch(0.971 0.016 ");
    expect(deriveThemeSpecimenColors(stone).canvas).toContain("oklch(0.957 0.0102 ");
    expect(deriveThemeSpecimenColors(light).canvas).toContain("oklch(0.985 ");
    expect(deriveThemeSpecimenColors(ink).canvas).toContain("oklch(0.985 0 ");
    expect(deriveThemeSpecimenColors(slate).syntax.keyword).not.toBe(
      deriveThemeSpecimenColors(espresso).syntax.keyword,
    );

    const slices = themeSwatchSlices(basalt);
    expect(slices.map((s) => s.flex)).toEqual(["22", "60", "12", "6"]);
    expect(slices.every((s) => s.color.startsWith("oklch("))).toBe(true);
  });
});

describe("mountThemeDock", () => {
  it("renders headerless single-row dock with concentric geometry, crisp active border, and hover-intent damping", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const ordered = orderThemesByPolarity(themes).ordered;
    const onSelectIndex = vi.fn();
    const onConfirm = vi.fn();

    const dock = mountThemeDock(container, {
      themes: ordered,
      activeIndex: 0,
      onSelectIndex,
      onConfirm,
    });

    // Headerless single-row dock with concentric radii.
    expect(dock.element.querySelector("[data-theme-dock-label]")).toBeNull();
    expect(dock.element.querySelector("[data-theme-dock-badge]")).toBeNull();
    expect(
      dock.element.querySelector("[data-theme-dock-description]"),
    ).toBeNull();
    expect(dock.element.querySelector("[data-theme-dock-counter]")).toBeNull();
    expect(dock.element.className).toContain("rounded-[12px]");
    expect(dock.element.className).toContain("p-2");
    expect(dock.element.innerHTML).not.toContain("ring-2");
    expect(dock.element.innerHTML).not.toContain("ring-offset-2");
    expect(dock.element.innerHTML).not.toContain("scale-[1.04]");
    expect(dock.element.innerHTML).not.toContain("group-focus-visible:outline");

    expect(
      dock.element.querySelectorAll("[data-theme-chip-label]"),
    ).toHaveLength(ordered.length);
    const darkChip = dock.element.querySelector<HTMLButtonElement>(
      'button[data-theme-chip="dark"]',
    )!;
    const darkBorder = darkChip.querySelector<HTMLElement>(
      "[data-theme-chip-border]",
    )!;
    expect(darkChip.className).toContain("bg-[var(--sat-wash-hover)]");
    expect(darkBorder.style.boxShadow).toBe(
      "inset 0 0 0 1.5px var(--sat-accent-primary)",
    );
    expect(
      darkChip.querySelector("[data-theme-chip-label]")?.textContent,
    ).toBe("Basalt");

    const amoledIndex = ordered.findIndex((t) => t.id === "amoled");
    dock.update({ activeIndex: amoledIndex });
    expect(darkChip.getAttribute("aria-pressed")).toBe("false");
    expect(darkBorder.style.boxShadow).toBe("none");
    const amoledChip = dock.element.querySelector<HTMLButtonElement>(
      'button[data-theme-chip="amoled"]',
    )!;
    expect(amoledChip.getAttribute("aria-pressed")).toBe("true");
    expect(
      amoledChip.querySelector<HTMLElement>("[data-theme-chip-border]")?.style
        .boxShadow,
    ).toBe("inset 0 0 0 1.5px var(--sat-accent-primary)");

    const paperIndex = ordered.findIndex((t) => t.id === "paper");
    const paperChip = dock.element.querySelector<HTMLButtonElement>(
      'button[data-theme-chip="paper"]',
    )!;
    expect(paperChip).not.toBeNull();

    vi.useFakeTimers();
    try {
      paperChip.dispatchEvent(new Event("pointerenter"));
      expect(onSelectIndex).not.toHaveBeenCalled();

      // Leaving before the hover-intent window cancels preview.
      vi.advanceTimersByTime(THEME_DOCK_HOVER_INTENT_MS - 10);
      paperChip.dispatchEvent(new Event("pointerleave"));
      vi.advanceTimersByTime(THEME_DOCK_HOVER_INTENT_MS);
      expect(onSelectIndex).not.toHaveBeenCalled();

      // Dwelling past the window fires live preview.
      paperChip.dispatchEvent(new Event("pointerenter"));
      vi.advanceTimersByTime(THEME_DOCK_HOVER_INTENT_MS);
      expect(onSelectIndex).toHaveBeenCalledWith(paperIndex);

      // Clicking cancels any pending hover timer and commits immediately.
      const stoneChip = dock.element.querySelector<HTMLButtonElement>(
        'button[data-theme-chip="stone"]',
      )!;
      onSelectIndex.mockClear();
      stoneChip.dispatchEvent(new Event("pointerenter"));
      stoneChip.click();
      vi.advanceTimersByTime(THEME_DOCK_HOVER_INTENT_MS * 2);
      expect(onSelectIndex).not.toHaveBeenCalled();
      expect(onConfirm).toHaveBeenCalledWith(
        ordered[ordered.findIndex((t) => t.id === "stone")],
        expect.objectContaining({ x: expect.any(Number), y: expect.any(Number) }),
      );
    } finally {
      vi.useRealTimers();
    }

    dock.destroy();
    expect(container.querySelector("[data-theme-dock]")).toBeNull();
  });
});

describe("mountThemeSpecimenGrid", () => {
  it("renders Dark and Light radiogroup sections, tracks selection, and supports keyboard arrows", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const onSelectTheme = vi.fn();

    const grid = mountThemeSpecimenGrid(container, {
      themes,
      selectedThemeId: "dark",
      onSelectTheme,
    });

    expect(grid.element.getAttribute("role")).toBe("radiogroup");
    const darkTile = grid.element.querySelector<HTMLButtonElement>(
      'button[data-theme-specimen="dark"]',
    )!;
    const paperTile = grid.element.querySelector<HTMLButtonElement>(
      'button[data-theme-specimen="paper"]',
    )!;
    expect(darkTile.getAttribute("aria-checked")).toBe("true");
    expect(paperTile.getAttribute("aria-checked")).toBe("false");
    expect(darkTile.textContent).toContain("#note");
    expect(darkTile.textContent).toContain('constok="1"');

    paperTile.click();
    expect(onSelectTheme).toHaveBeenCalledWith("paper");

    grid.update({ selectedThemeId: "paper" });
    expect(darkTile.getAttribute("aria-checked")).toBe("false");
    expect(paperTile.getAttribute("aria-checked")).toBe("true");

    darkTile.focus();
    darkTile.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
    );
    expect(onSelectTheme).toHaveBeenCalledTimes(2);

    grid.destroy();
    expect(container.querySelector("[data-theme-specimen-grid]")).toBeNull();
  });
});
