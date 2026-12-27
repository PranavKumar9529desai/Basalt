// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { mountNativeVaultSplash } from "./hostChrome";
import {
  computePreviewScale,
  mountSplashWorkspacePreview,
  PREVIEW_MAX_SCALE,
  PREVIEW_MIN_SCALE,
  PREVIEW_VIRTUAL_HEIGHT,
  PREVIEW_VIRTUAL_WIDTH,
} from "./splashWorkspacePreview";

describe("splashWorkspacePreview", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("clamps uniform scaling math between min and max floors", () => {
    expect(computePreviewScale(0, 0)).toBe(PREVIEW_MIN_SCALE);
    expect(computePreviewScale(200, 200)).toBe(PREVIEW_MIN_SCALE);
    expect(computePreviewScale(3000, 2000)).toBe(PREVIEW_MAX_SCALE);

    const mid = computePreviewScale(930, 585);
    expect(mid).toBeCloseTo(0.75, 4);
  });

  it("mounts real CodeMirror 6 editor with pure Markdown, switches notes, and updates scale", () => {
    const stage = document.createElement("div");
    document.body.appendChild(stage);

    const preview = mountSplashWorkspacePreview({ stageEl: stage });
    stage.appendChild(preview.element);

    // Real CodeMirror 6 surface mounted without any VaultRuntime.
    const cmEditor = preview.element.querySelector(".cm-editor");
    expect(cmEditor).not.toBeNull();
    expect(preview.element.textContent).not.toContain("Properties");
    expect(preview.element.textContent).toContain("Welcome to Basalt");
    // No duplicate caption buttons inside the preview tab strip.
    expect(
      preview.element.querySelector("[data-splash-preview-tabs] button"),
    ).toBeNull();

    // Switching in-memory notes swaps the live CM6 EditorState.
    preview.selectNote("markdown");
    expect(preview.getActiveNoteId()).toBe("markdown");
    expect(preview.view.state.doc.toString()).toContain("Live Preview & Formatting");

    const shortcutBtn = preview.element.querySelector<HTMLButtonElement>(
      'button[aria-label="Preview Shortcuts"]',
    );
    expect(shortcutBtn).not.toBeNull();
    shortcutBtn!.click();
    expect(preview.getActiveNoteId()).toBe("shortcuts");
    expect(preview.view.state.doc.toString()).toContain("Keyboard Flow");

    // Math & Mermaid, Tables, and Dataview preview docs are selectable.
    for (const [id, title, snippet] of [
      ["math-mermaid", "Math & Mermaid", "```mermaid"],
      ["tables", "Tables", "| Surface | Target |"],
      ["dataview", "Dataview", "```dataview"],
    ] as const) {
      const btn = preview.element.querySelector<HTMLButtonElement>(
        `button[aria-label="Preview ${title}"]`,
      );
      expect(btn).not.toBeNull();
      btn!.click();
      expect(preview.getActiveNoteId()).toBe(id);
      expect(preview.view.state.doc.toString()).toContain(snippet);
    }

    // Layout scaling updates outer frame dimensions and hides below 860px.
    const measureSpy = vi.spyOn(preview.view, "requestMeasure");
    preview.updateLayout(930, 585, 1440);
    expect(preview.isHidden()).toBe(false);
    expect(preview.getScale()).toBeCloseTo(0.75, 4);
    expect(preview.frameEl.style.width).toBe(
      `${Math.round(PREVIEW_VIRTUAL_WIDTH * 0.75)}px`,
    );
    expect(preview.frameEl.style.height).toBe(
      `${Math.round(PREVIEW_VIRTUAL_HEIGHT * 0.75)}px`,
    );
    expect(measureSpy).toHaveBeenCalled();

    preview.updateLayout(500, 500, 720);
    expect(preview.isHidden()).toBe(true);
    expect(preview.element.style.display).toBe("none");

    // Cursor token reveal: focusing and moving selection onto syntax-bearing
    // text reveals raw Markdown delimiters; toggling Reading view clears it.
    preview.updateLayout(930, 585, 1440);
    preview.selectNote("welcome");
    const docText = preview.view.state.doc.toString();
    const boldOffset = docText.indexOf("**only at the cursor**");
    expect(boldOffset).toBeGreaterThan(0);
    preview.view.focus();
    preview.view.dispatch({ selection: { anchor: boldOffset + 3 } });
    expect(preview.view.state.selection.main.head).toBe(boldOffset + 3);
    expect(preview.view.dom.textContent).toContain("only at the cursor");

    const modeToggle = preview.element.querySelector<HTMLButtonElement>(
      'button[aria-label="Toggle reading view"], button[aria-label="Switch to reading view"]',
    );
    expect(modeToggle).not.toBeNull();
    modeToggle!.click();
    expect(preview.view.state.selection.main.head).toBe(0);
    expect(preview.view.state.readOnly).toBe(true);

    preview.destroy();
    expect(document.body.querySelector("[data-splash-preview]")).toBeNull();
  });

  it("discards lazily resolved preview safely if splash is destroyed first", async () => {
    let resolvePreview!: (handle: ReturnType<typeof mountSplashWorkspacePreview>) => void;
    const fakeDestroy = vi.fn();
    const fakeHandle = {
      element: document.createElement("div"),
      destroy: fakeDestroy,
    } as unknown as ReturnType<typeof mountSplashWorkspacePreview>;

    const loadPreview = vi.fn(
      () =>
        new Promise<ReturnType<typeof mountSplashWorkspacePreview>>((res) => {
          resolvePreview = res;
        }),
    );

    const splash = mountNativeVaultSplash({
      isIndexing: false,
      status: null,
      onOpenVault: vi.fn(),
      onCreateVault: vi.fn(),
      loadPreview,
    });
    document.body.appendChild(splash.element);

    // Wait one rAF so loadPreview is invoked.
    await new Promise((r) => requestAnimationFrame(() => r(undefined)));
    splash.destroy();

    resolvePreview(fakeHandle);
    await Promise.resolve();
    await Promise.resolve();
    expect(fakeDestroy).toHaveBeenCalledTimes(1);
  });
});
