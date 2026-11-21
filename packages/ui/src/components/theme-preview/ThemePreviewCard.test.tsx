import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import type { ThemeMeta } from "@workspace/theme/manifest";
import { ThemePreviewCard } from "./ThemePreviewCard";
import { MINI_GEOMETRY } from "./mini-geometry";

const mockTheme: ThemeMeta = {
  id: "gruvbox",
  label: "Gruvbox",
  mode: "dark",
  description: "Dracula classic dark purple.",
};

/** The app's own chrome metrics — the source of truth the miniature must copy. */
/** Walk up from the runner's cwd: vitest's own URL is not a file URL in jsdom. */
function findTokensFile(): string {
  let dir = process.cwd();
  for (let depth = 0; depth < 6; depth += 1) {
    for (const candidate of [
      join(dir, "packages/theme/tokens/component.json"),
      join(dir, "../theme/tokens/component.json"),
    ]) {
      if (existsSync(candidate)) return candidate;
    }
    dir = dirname(dir);
  }
  throw new Error("could not locate packages/theme/tokens/component.json");
}

function readChromeTokens(): Record<string, string> {
  const parsed: unknown = JSON.parse(readFileSync(findTokensFile(), "utf8"));
  if (!parsed || typeof parsed !== "object" || !("chrome" in parsed)) {
    throw new Error("component.json has no chrome block");
  }
  const chrome = parsed.chrome;
  if (!chrome || typeof chrome !== "object") {
    throw new Error("component.json chrome block is not an object");
  }
  const tokens: Record<string, string> = {};
  for (const [key, value] of Object.entries(chrome)) {
    if (typeof value === "string") tokens[key] = value;
  }
  return tokens;
}

const chromeTokens = readChromeTokens();

describe("ThemePreviewCard", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders with data-theme and data-theme-mode attributes", () => {
    const { container } = render(<ThemePreviewCard theme={mockTheme} />);
    const card = container.firstElementChild as HTMLElement;
    expect(card.getAttribute("data-theme")).toBe("gruvbox");
    expect(card.getAttribute("data-theme-mode")).toBe("dark");
  });

  it("displays note title, Basalt features, and status bar content", () => {
    const { container } = render(<ThemePreviewCard theme={mockTheme} />);
    expect(container.textContent).toContain("Basalt Workspace");
    expect(container.textContent).toContain("Core Architectural Features");
    expect(container.textContent).toContain("Single-Renderer");
    expect(container.textContent).toContain("358 words");
  });

  it("wraps static content in the real frame and ribbon", () => {
    const { container } = render(<ThemePreviewCard theme={mockTheme} />);
    // Real chrome, not a drawing: the ribbon primitive and the tab grammar.
    expect(container.querySelector(".sat-ribbon")).not.toBeNull();
    expect(container.querySelector(".sat-tab-active")).not.toBeNull();
  });

  it("keeps the miniature out of the tab order and the accessibility tree", () => {
    const { container } = render(<ThemePreviewCard theme={mockTheme} />);
    const miniature = container.querySelector("[inert]") as HTMLElement;
    expect(miniature.getAttribute("aria-hidden")).toBe("true");
    const affordance = container.querySelector("button") as HTMLElement;
    expect(affordance.getAttribute("aria-label")).toContain("Gruvbox");
  });

  it("handles click events", () => {
    const handleClick = vi.fn();
    const { container } = render(
      <ThemePreviewCard theme={mockTheme} onClick={handleClick} />,
    );

    // The overlay button is the card's affordance; the wrapper is decoration.
    const affordance = container.querySelector("button") as HTMLButtonElement;
    fireEvent.click(affordance);
    expect(handleClick).toHaveBeenCalledTimes(1);
  });

  it("scales the miniature with the requested width", () => {
    const { container } = render(<ThemePreviewCard theme={mockTheme} width={480} />);
    const card = container.firstElementChild as HTMLElement;
    expect(card.style.width).toBe("480px");
    // The window itself stays at its authored size and is zoomed down; jsdom
    // drops the non-standard `zoom` property, so only the frame size is checked.
    const miniature = container.querySelector("[inert]") as HTMLElement | null;
    expect(miniature?.style.width).toBe("1180px");
  });

  it("applies the accent border and ring when selected", () => {
    const { rerender, container } = render(
      <ThemePreviewCard theme={mockTheme} isSelected={false} />,
    );
    const card = container.firstElementChild as HTMLElement;
    expect(card.className).toContain("border-[var(--sat-layout-border)]");

    rerender(<ThemePreviewCard theme={mockTheme} isSelected={true} />);
    expect(card.className).toContain("border-[var(--sat-accent-fill)]");
    expect(card.className).toContain("ring-2");
  });
});

describe("miniature geometry", () => {
  it("matches the chrome tokens, so the preview cannot draw an older window", () => {
    expect(`${MINI_GEOMETRY.band}px`).toBe(chromeTokens.headerHeight);
    expect(`${MINI_GEOMETRY.tab}px`).toBe(chromeTokens.tabHeight);
    expect(`${MINI_GEOMETRY.ribbon}px`).toBe(chromeTokens.ribbonWidth);
    expect(`${MINI_GEOMETRY.status}px`).toBe(chromeTokens.statusBarHeight);
  });

  it("reserves a top gutter without changing the band's internal alignment", () => {
    expect(Number.parseInt(chromeTokens.topGutter, 10)).toBeGreaterThanOrEqual(6);
    expect(Number.parseInt(chromeTokens.headerHeight, 10)).toBe(
      Number.parseInt(chromeTokens.tabHeight, 10) + 1,
    );
  });
});
