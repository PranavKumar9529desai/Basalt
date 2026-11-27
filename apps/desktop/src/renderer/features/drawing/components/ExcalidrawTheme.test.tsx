import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { ExcalidrawWrapper } from "./ExcalidrawWrapper";
import { waitForDrawingReady } from "../lib/benchHook";

const holder = vi.hoisted(() => ({
  theme: "",
  excalidrawAPI: undefined as
    | ((api: { getSceneElements: () => readonly unknown[] }) => void)
    | undefined,
  onChange: undefined as
    | ((
        elements: readonly unknown[],
        appState: Record<string, unknown>,
        files: Record<string, unknown>,
      ) => void)
    | undefined,
}));

vi.mock("@excalidraw/excalidraw", () => ({
  Excalidraw: (props: {
    theme: string;
    excalidrawAPI?: typeof holder.excalidrawAPI;
    onChange?: typeof holder.onChange;
  }) => {
    holder.theme = props.theme;
    holder.excalidrawAPI = props.excalidrawAPI;
    holder.onChange = props.onChange;
    return null;
  },
}));
vi.mock("../lib/darkCanvasColors", () => ({
  setDarkCanvasMapping: vi.fn(),
}));
vi.mock("../lib/defaultLibraries", () => ({
  scheduleDefaultLibrarySeed: vi.fn(),
}));
vi.mock("../lib/scene", () => ({
  CANVAS_BG: "transparent",
}));
vi.mock("../lib/pasteImage", () => ({
  handleDrawingPaste: vi.fn(),
}));
vi.mock("@workspace/views", () => ({
  useViewServices: () => ({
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

  it("resolves waitForDrawingReady when initialData hydrates via onChange after excalidrawAPI", async () => {
    const initialElements = Array.from({ length: 50 }, (_, i) => ({ id: `el-${i}` }));
    let hydrated: readonly unknown[] = [];
    const fakeApi = { getSceneElements: () => hydrated };

    const pending = waitForDrawingReady(50, 1000);
    render(
      <ExcalidrawWrapper
        initialData={{ elements: initialElements as never[], appState: {}, files: {} }}
        onChange={vi.fn()}
      />,
    );

    // Excalidraw calls excalidrawAPI in its constructor before initializeScene populates elements.
    holder.excalidrawAPI?.(fakeApi);
    hydrated = initialElements;
    holder.onChange?.(initialElements, {}, {});

    await expect(pending).resolves.toBe(fakeApi);
  });

  it("resolves waitForDrawingReady when the API arrives already hydrated", async () => {
    const elements = Array.from({ length: 50 }, (_, i) => ({ id: `el-${i}` }));
    const fakeApi = { getSceneElements: () => elements };
    const pending = waitForDrawingReady(50, 1000);

    render(<ExcalidrawWrapper initialData={null} onChange={vi.fn()} />);
    // No onChange follows this call — readiness must come from the API check.
    holder.excalidrawAPI?.(fakeApi);

    await expect(pending).resolves.toBe(fakeApi);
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
    expect(css).toContain("background-color: var(--sat-accent-fill)");
    expect(css).toContain("color: var(--sat-text-inverse)");
  });
});
