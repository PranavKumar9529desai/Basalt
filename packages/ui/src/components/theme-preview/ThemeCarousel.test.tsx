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

  it("renders active theme label and description", () => {
    render(
      <ThemeCarousel
        themes={mockThemes}
        activeIndex={0}
        onSelectIndex={vi.fn()}
      />,
    );
    expect(screen.getByText("Dark")).toBeTruthy();
    expect(screen.getByText("Default dark theme")).toBeTruthy();
  });

  it("calls onSelectIndex when clicking an inactive theme indicator dot", () => {
    const handleSelect = vi.fn();
    render(
      <ThemeCarousel
        themes={mockThemes}
        activeIndex={0}
        onSelectIndex={handleSelect}
      />,
    );

    const lightDot = screen.getByLabelText("Select Light");
    fireEvent.click(lightDot);
    expect(handleSelect).toHaveBeenCalledWith(1);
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

    // Active card is index 0
    const buttons = container.querySelectorAll("button[data-theme='dark']");
    expect(buttons.length).toBeGreaterThan(0);
    fireEvent.click(buttons[0]);
    expect(handleConfirm).toHaveBeenCalledWith(mockThemes[0]);
  });
});
