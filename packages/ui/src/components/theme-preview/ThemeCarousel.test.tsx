import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ThemeMeta } from "@workspace/theme/manifest";
import { ThemeCarousel } from "./ThemeCarousel";

const mockThemes: ThemeMeta[] = [
  { id: "dark", label: "Dark", mode: "dark", description: "Default dark theme" },
  { id: "light", label: "Light", mode: "light", description: "Bright light theme" },
  { id: "dracula", label: "Dracula", mode: "dark", description: "Classic purple" },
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

    // Inactive card has data-theme="light"
    const lightButton = container.querySelector("button[data-theme='light']");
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

    const buttons = container.querySelectorAll("button[data-theme='dark']");
    expect(buttons.length).toBeGreaterThan(0);
    fireEvent.click(buttons[0]);
    expect(handleConfirm).toHaveBeenCalledWith(
      mockThemes[0],
      expect.objectContaining({ x: expect.any(Number), y: expect.any(Number) }),
    );
  });
});
