import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import type { ThemeMeta } from "@workspace/theme/manifest";
import { ThemePreviewCard } from "./ThemePreviewCard";

const mockTheme: ThemeMeta = {
  id: "dracula",
  label: "Dracula",
  mode: "dark",
  description: "Dracula classic dark purple.",
};

describe("ThemePreviewCard", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders with data-theme and data-theme-mode attributes", () => {
    const { container } = render(<ThemePreviewCard theme={mockTheme} />);
    const card = container.firstElementChild as HTMLElement;
    expect(card.getAttribute("data-theme")).toBe("dracula");
    expect(card.getAttribute("data-theme-mode")).toBe("dark");
  });

  it("displays note title, Basalt features, and status bar content", () => {
    const { container } = render(<ThemePreviewCard theme={mockTheme} />);
    expect(container.textContent).toContain("Basalt Workspace");
    expect(container.textContent).toContain("Core Architectural Features");
    expect(container.textContent).toContain("Single-Renderer");
    expect(container.textContent).toContain("358 words");
  });

  it("handles click events", () => {
    const handleClick = vi.fn();
    const { container } = render(
      <ThemePreviewCard theme={mockTheme} onClick={handleClick} />,
    );

    const card = container.firstElementChild as HTMLElement;
    fireEvent.click(card);
    expect(handleClick).toHaveBeenCalledTimes(1);
  });

  it("applies accent ring when isSelected is true", () => {
    const { rerender, container } = render(
      <ThemePreviewCard theme={mockTheme} isSelected={false} />,
    );
    const card = container.firstElementChild as HTMLElement;
    expect(card.className).toContain("border-[var(--sat-layout-border)]");

    rerender(<ThemePreviewCard theme={mockTheme} isSelected={true} />);
    expect(card.className).toContain("border-[var(--sat-accent-primary)]");
    expect(card.className).toContain("ring-2");
  });
});
