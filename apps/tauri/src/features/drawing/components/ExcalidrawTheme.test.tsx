import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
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
    findNote: () => undefined,
  }),
}));

afterEach(() => {
  delete document.documentElement.dataset.themeMode;
});

describe("<ExcalidrawWrapper /> theme signal", () => {
  it("renders light Excalidraw theme from the mode signal without matchMedia", () => {
    // jsdom lacks matchMedia; stub to prove the wrapper never consults it.
    const matchMediaSpy = vi.fn();
    window.matchMedia =
      matchMediaSpy as unknown as typeof window.matchMedia;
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
