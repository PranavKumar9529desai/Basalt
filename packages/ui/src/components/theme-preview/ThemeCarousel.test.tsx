import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ThemeMeta } from "@workspace/theme/manifest";
import { ThemeCarousel } from "./ThemeCarousel";

const mockThemes: ThemeMeta[] = [
  {
    id: "dark",
    label: "Dark",
    mode: "dark",
    description: "Default dark theme",
  },
  {
    id: "light",
    label: "Light",
    mode: "light",
    description: "Bright light theme",
  },
  {
    id: "monokai",
    label: "Monokai",
    mode: "dark",
    description: "Classic warm palette",
  },
];

describe("ThemeCarousel", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders active theme label in spotlight", () => {
    render(
      <ThemeCarousel
        themes={mockThemes}
        activeIndex={0}
        onSelectIndex={vi.fn()}
      />,
    );
    expect(screen.getByText("Dark")).toBeTruthy();
  });

  it("calls onSelectIndex when clicking an inactive card", () => {
    const handleSelect = vi.fn();
    const { container } = render(
      <ThemeCarousel
        themes={mockThemes}
        activeIndex={0}
        onSelectIndex={handleSelect}
      />,
    );

    // The card's affordance is the hit-surface button inside the wrapper.
    const lightButton = container.querySelector("[data-theme='light'] button");
    expect(lightButton).toBeTruthy();
    if (lightButton) {
      fireEvent.click(lightButton);
      expect(handleSelect).toHaveBeenCalledWith(1);
    }
  });

  it("calls onConfirm when clicking the active card", () => {
    const handleConfirm = vi.fn();
    const { container } = render(
      <ThemeCarousel
        themes={mockThemes}
        activeIndex={0}
        onSelectIndex={vi.fn()}
        onConfirm={handleConfirm}
      />,
    );

    const buttons = container.querySelectorAll("[data-theme='dark'] button");
    expect(buttons.length).toBeGreaterThan(0);
    fireEvent.click(buttons[0]);
    expect(handleConfirm).toHaveBeenCalledWith(
      mockThemes[0],
      expect.objectContaining({ x: expect.any(Number), y: expect.any(Number) }),
    );
  });

  it("pre-mounts the arriving card outside the visible fan", () => {
    // 10 themes → the modulo window runs, so there are staged slots. At
    // activeIndex 4 the window covers indices 1..7: t1 enters from the left,
    // t7 waits on the right, both mounted but hidden.
    const many = Array.from({ length: 10 }, (_, i) => ({
      id: `t${i}`,
      label: `T${i}`,
      mode: "dark",
    })) as unknown as ThemeMeta[];
    const { container } = render(
      <ThemeCarousel themes={many} activeIndex={4} onSelectIndex={vi.fn()} />,
    );

    const cards = [...container.querySelectorAll("[data-theme]")] as HTMLElement[];
    expect(cards).toHaveLength(7);

    const staged = container.querySelector("[data-theme='t1']")
      ?.parentElement as HTMLElement | null;
    // Hidden means not painted, not hit-testable, not in the tab order.
    expect(staged?.style.visibility).toBe("hidden");

    // The fan the user sees is still five cards wide.
    const visible = cards.filter(
      (card) => card.parentElement?.style.visibility !== "hidden",
    );
    expect(visible).toHaveLength(5);
  });

  it("renders within an accessible landmark region containing spotlight", () => {
    render(
      <ThemeCarousel
        themes={mockThemes}
        activeIndex={0}
        onSelectIndex={vi.fn()}
      />,
    );
    const region = screen.getByRole("region", { name: "Theme carousel" });
    expect(region).toBeTruthy();
    expect(
      screen.getByRole("heading", { level: 2, name: "Dark" }),
    ).toBeTruthy();
  });
});
