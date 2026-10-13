import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { ExcalidrawWrapper } from "./ExcalidrawWrapper";

const holder = vi.hoisted(() => ({ theme: "" }));

vi.mock("@excalidraw/excalidraw", () => ({
  Excalidraw: (props: { theme: string }) => {
    holder.theme = props.theme;
    return null;
  },
}));
vi.mock("../lib/darkCanvasColors", () => ({
  setDarkCanvasMapping: vi.fn(),
}));
vi.mock("../lib/defaultLibraries", () => ({
  loadDefaultLibraries: () => [],
}));
vi.mock("../lib/scene", () => ({
  CANVAS_BG: "transparent",
}));
vi.mock("../lib/pasteImage", () => ({
  handleDrawingPaste: vi.fn(),
}));
vi.mock("@workspace/views", () => ({
  useLeafServices: () => ({
    readPasteImage: async () => null,
    openNote: () => {},
  }),
}));

afterEach(() => {
  delete document.documentElement.dataset.themeMode;
});

describe("<ExcalidrawWrapper /> theme signal", () => {
  it("renders light Excalidraw theme from the mode signal without matchMedia", () => {
    // jsdom lacks matchMedia; stub to prove the wrapper never consults it.
    const matchMediaSpy = vi.fn();
    window.matchMedia = matchMediaSpy as unknown as typeof window.matchMedia;
    document.documentElement.dataset.themeMode = "light";
    render(<ExcalidrawWrapper initialData={null} onChange={vi.fn()} />);
    expect(holder.theme).toBe("light");
    expect(matchMediaSpy).not.toHaveBeenCalled();
  });

  it("falls back to dark when the mode signal is absent", () => {
    render(<ExcalidrawWrapper initialData={null} onChange={vi.fn()} />);
    expect(holder.theme).toBe("dark");
  });
});

describe("drawing-chrome.css theme bridge", () => {
  it("maps Excalidraw surfaces and library panel to Basalt --sat-* tokens", () => {
    const cssPath = path.resolve(__dirname, "./drawing-chrome.css");
    const css = fs.readFileSync(cssPath, "utf-8");

    // Surface tokens mapped
    expect(css).toContain("--sidebar-bg-color: var(--sat-surface-1)");
    expect(css).toContain("--sidebar-border-color: var(--sat-layout-border)");
    expect(css).toContain("--island-bg-color: var(--sat-surface-2)");
    expect(css).toContain("--text-primary-color: var(--sat-text-primary)");

    // Library panel text hierarchy restored from --color-primary to Basalt text tokens
    expect(css).toContain(".library-menu-items-container__header");
    expect(css).toContain("color: var(--sat-text-primary)");
    expect(css).toContain(".library-menu-items__no-items__label");
    expect(css).toContain(".library-menu-items__no-items");
    expect(css).toContain("color: var(--sat-text-muted)");

    // Library browse button uses Basalt accent with high-contrast inverse text
    expect(css).toContain(".library-menu-browse-button");
    expect(css).toContain("background-color: var(--sat-accent-primary)");
    expect(css).toContain("color: var(--sat-text-inverse)");
  });
});
