import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { stemOf } from "@workspace/ui";
import {
  detectTheme,
  downloadBlob,
  exportSceneToBlob,
  exportSceneToSvg,
} from "./lib/export";
import type { SceneSnapshot } from "./lib/scene";
import type { DrawingNativeViewServices } from "./viewTypes";

export interface DrawingViewActionsDeps {
  readonly getScene: () => SceneSnapshot | null;
  readonly getSourcePath: () => string;
  readonly getApi: () => ExcalidrawImperativeAPI | null;
  readonly findLinkTarget: DrawingNativeViewServices["findLinkTarget"];
  readonly showError: (message: string) => void;
}

export interface DrawingViewActions {
  exportSvg(): Promise<void>;
  exportPng(): Promise<void>;
  zoomToFit(): void;
  loadLibraryFromUrl(): Promise<void>;
}

export function createDrawingViewActions(
  deps: DrawingViewActionsDeps,
): DrawingViewActions {
  const downloadName = (extension: string): string =>
    `${stemOf(deps.getSourcePath()) || "drawing"}.${extension}`;

  const exportSvg = async (): Promise<void> => {
    const scene = deps.getScene();
    if (!scene) return;
    try {
      const svg = await exportSceneToSvg(
        scene.elements,
        scene.appState,
        scene.files,
        {
          background: "theme",
          theme: detectTheme(),
          transclusionDeps: {
            findLinkTarget: deps.findLinkTarget,
            sourcePath: deps.getSourcePath(),
          },
        },
      );
      const svgString = new XMLSerializer().serializeToString(svg);
      const blob = new Blob([svgString], {
        type: "image/svg+xml;charset=utf-8",
      });
      downloadBlob(blob, downloadName("svg"));
    } catch (err) {
      console.error("Failed to export SVG:", err);
      deps.showError(
        `Failed to export SVG: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  };

  const exportPng = async (): Promise<void> => {
    const scene = deps.getScene();
    if (!scene) return;
    try {
      const blob = await exportSceneToBlob(
        scene.elements,
        scene.appState,
        scene.files,
        {
          background: "theme",
          theme: detectTheme(),
          transclusionDeps: {
            findLinkTarget: deps.findLinkTarget,
            sourcePath: deps.getSourcePath(),
          },
        },
      );
      downloadBlob(blob, downloadName("png"));
    } catch (err) {
      console.error("Failed to export PNG:", err);
      deps.showError(
        `Failed to export PNG: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  };

  const zoomToFit = (): void => {
    deps.getApi()?.scrollToContent?.(undefined, { fitToViewport: true });
  };

  const loadLibraryFromUrl = async (): Promise<void> => {
    const url = window.prompt("Enter .excalidrawlib URL:");
    if (!url) return;
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const library = await response.json();
      const items = Array.isArray(library) ? library : library.items;
      if (!Array.isArray(items)) throw new Error("Invalid library format");
      await deps.getApi()?.updateLibrary?.({
        libraryItems: items,
        merge: true,
        prompt: false,
      });
    } catch (err) {
      console.error("Failed to load library:", err);
      deps.showError(
        `Failed to load library: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  };

  return { exportSvg, exportPng, zoomToFit, loadLibraryFromUrl };
}
