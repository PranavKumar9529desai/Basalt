import type { AppState, BinaryFiles } from "@excalidraw/excalidraw/types";
import type {
  ExcalidrawElement,
  NonDeleted,
} from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawElementStub, ExcalidrawAppStateStub } from "../types";
import { CANVAS_BG, darkModePreInvert, getSurfaceColor } from "./scene";
import { withDarkCanvasMappingSuspended } from "./darkCanvasColors";
import { getDrawingFeatureState } from "./drawingFeatureState";
import type { TransclusionLoaderDeps } from "../transclusion/loader";
import { materializeTransclusionElementsForExport } from "../transclusion/loader";

/**
 * How the exported image should treat its background.
 * - "none":  fully transparent — the host surface (note / editor) shows through.
 *            Used for in-note embeds so drawings melt into the note.
 * - "theme": solid background baked from the live `--sat-surface-1` token,
 *            pre-inverted when the drawing is dark so Excalidraw's dark-mode
 *            filter recovers the exact theme colour. Used for downloads.
 */
export type ExportBackground = "none" | "theme";

export interface ExportSceneOptions {
  background?: ExportBackground;
  theme?: "light" | "dark";
  transclusionDeps?: TransclusionLoaderDeps;
}

/** Read the binary mode signal written by ThemeProvider — never parse theme ids. */
export function detectTheme(): "light" | "dark" {
  if (typeof document === "undefined") return "dark";
  const m = document.documentElement.dataset.themeMode;
  if (m === "light") return "light";
  return "dark";
}

export function exportAppState(
  appState: Partial<ExcalidrawAppStateStub> | undefined,
  background: ExportBackground,
  overrideTheme?: "light" | "dark",
): Partial<Omit<AppState, "offsetTop" | "offsetLeft">> {
  const theme = overrideTheme ?? appState?.theme ?? detectTheme();
  const exportWithDarkMode = theme === "dark";
  // ExcalidrawAppStateStub's loose shapes (e.g. zoom) don't satisfy the
  // branded AppState types; the original code cast similarly.
  return {
    ...appState,
    exportBackground: background === "theme",
    exportWithDarkMode,
    theme,
    viewBackgroundColor:
      background === "theme"
        ? exportWithDarkMode
          ? darkModePreInvert(getSurfaceColor())
          : getSurfaceColor()
        : CANVAS_BG,
  } as unknown as Partial<Omit<AppState, "offsetTop" | "offsetLeft">>;
}

/**
 * Triggers a browser download for a given Blob.
 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Exports scene elements and state to an SVG element via Excalidraw's export
 * engine. Dynamically imports `@excalidraw/excalidraw` so non-drawing views
 * never pay the bundle cost.
 */
export async function exportSceneToSvg(
  elements: readonly ExcalidrawElementStub[],
  appState?: Partial<ExcalidrawAppStateStub>,
  files?: Record<string, unknown>,
  opts: ExportSceneOptions = {},
): Promise<SVGSVGElement> {
  const [{ exportToSvg }, resolvedElements] = await Promise.all([
    import("@excalidraw/excalidraw"),
    materializeTransclusionElementsForExport(elements, opts.transclusionDeps),
  ]);
  // Excalidraw's export engine applies its own dark inversion via ctx.filter
  // in bootstrapCanvas; our setter mapping must be off for those canvases or
  // every color double-inverts. Held across the async pipeline.
  const svg = await withDarkCanvasMappingSuspended(() =>
    exportToSvg({
      elements:
        resolvedElements as unknown as readonly NonDeleted<ExcalidrawElement>[],
      appState: exportAppState(appState, opts.background ?? "none", opts.theme),
      files: (files || {}) as unknown as BinaryFiles,
    }),
  );
  // Excalidraw sets `filter` as an XML attribute on the <svg>, but stylesheet
  // rules only apply `style.filter`, so CSS filter functions like
  // `invert(93%) hue-rotate(180deg)` need the inline declaration.
  const filterAttr = svg.getAttribute("filter");
  if (filterAttr && !svg.style.filter) {
    svg.style.filter = filterAttr;
  }
  return svg;
}

/**
 * Exports scene elements and state to a PNG Blob via Excalidraw's export engine.
 */
export async function exportSceneToBlob(
  elements: readonly ExcalidrawElementStub[],
  appState?: Partial<ExcalidrawAppStateStub>,
  files?: Record<string, unknown>,
  opts: ExportSceneOptions = {},
): Promise<Blob> {
  const [{ exportToBlob }, resolvedElements] = await Promise.all([
    import("@excalidraw/excalidraw"),
    materializeTransclusionElementsForExport(elements, opts.transclusionDeps),
  ]);
  // Same suspension as exportSceneToSvg: export canvases self-darken via
  // ctx.filter and must never receive mapped colors.
  return withDarkCanvasMappingSuspended(() =>
    exportToBlob({
      elements:
        resolvedElements as unknown as readonly NonDeleted<ExcalidrawElement>[],
      appState: exportAppState(appState, opts.background ?? "none", opts.theme),
      files: (files || {}) as unknown as BinaryFiles,
      mimeType: "image/png",
    }),
  );
}

const MAX_CONCURRENT_SVG_EXPORTS = 2;

function acquireSvgExportSlot(): Promise<void> {
  const state = getDrawingFeatureState();
  if (!state) return Promise.resolve();
  if (state.activeSvgExports < MAX_CONCURRENT_SVG_EXPORTS) {
    state.activeSvgExports += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    state.svgExportWaiters.push(resolve);
  });
}

function releaseSvgExportSlot(): void {
  const state = getDrawingFeatureState();
  if (!state) return;
  const next = state.svgExportWaiters.shift();
  if (next) {
    // Yield a frame/task when draining queued exports so already-settled cards paint.
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => next());
    } else {
      setTimeout(next, 0);
    }
    return;
  }
  state.activeSvgExports = Math.max(0, state.activeSvgExports - 1);
}

export interface DrawingPreviewDeps {
  /** Source-aware link identity for transclusions inside the drawing. */
  findLinkTarget?: TransclusionLoaderDeps["findLinkTarget"];
}

/**
 * Render a saved drawing file to an SVG string for in-note embeds
 * (`![[drawing]]`). Loads the scene via the same `read_drawing` command
 * the drawing leaf uses, then renders offscreen with a transparent
 * background so the preview melts into the note. Transclusions inside the
 * drawing resolve relative to the drawing itself (`path`). Returns null when
 * the drawing can't load (missing file, empty scene) — callers fall back to
 * the link chip, so embeds never break the note.
 */
export async function getDrawingSvgPreview(
  loadDrawing: (path: string) => Promise<{
    data_json: string;
  }>,
  path: string,
  deps: DrawingPreviewDeps = {},
): Promise<string | null> {
  try {
    const payload = await loadDrawing(path);
    const scene = JSON.parse(payload.data_json) as {
      elements?: readonly ExcalidrawElementStub[];
      appState?: Partial<ExcalidrawAppStateStub>;
      files?: Record<string, unknown>;
    };
    const elements = (scene.elements ?? []).filter((e) => !e.isDeleted);
    if (elements.length === 0) return null;
    await acquireSvgExportSlot();
    try {
      const currentTheme = detectTheme();
      const svg = await exportSceneToSvg(elements, scene.appState, scene.files, {
        background: "none",
        theme: currentTheme,
        transclusionDeps: { ...deps, sourcePath: path },
      });
      return new XMLSerializer().serializeToString(svg);
    } finally {
      releaseSvgExportSlot();
    }
  } catch (err) {
    console.error("Failed to render drawing preview:", err);
    return null;
  }
}
