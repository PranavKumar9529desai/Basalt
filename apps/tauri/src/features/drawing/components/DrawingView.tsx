import { lazy, memo, Suspense, useCallback, useEffect, useRef } from "react";
import type { LeafProps } from "@workspace/views";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useDrawingState } from "../hooks/useDrawingState";
import { DrawingHeaderActions } from "./DrawingHeaderActions";
import { setActiveDrawing } from "../lib/activeDrawing";

import {
  detectTheme,
  downloadBlob,
  exportSceneToBlob,
  exportSceneToSvg,
} from "../lib/export";
import { stemOf } from "@workspace/ui";
import { Textarea } from "@workspace/ui/components/ui/textarea";

const ExcalidrawWrapper = lazy(() =>
  import("./ExcalidrawWrapper").then((m) => ({ default: m.ExcalidrawWrapper })),
);

export const DrawingView = memo(function DrawingView({ tab }: LeafProps) {
  const {
    isLoaded,
    viewMode,
    initialData,
    rawMarkdown,
    sceneDataRef,
    onSceneChange,
    setRawMarkdown,
    toggleViewMode,
  } = useDrawingState({ tab });

  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);

  // StrictMode double-mount: each mount replaces the latch; cleanup nulls
  // it so a stale api from a torn-down leaf can't satisfy a bench poll.
  useEffect(() => () => setActiveDrawing(null), []);

  const handleApiReady = useCallback((api: ExcalidrawImperativeAPI) => {
    apiRef.current = api;
    setActiveDrawing(api);
  }, []);

  const handleExportSvg = useCallback(async () => {
    try {
      const svg = await exportSceneToSvg(
        sceneDataRef.current.elements,
        sceneDataRef.current.appState,
        sceneDataRef.current.files,
        { background: "theme", theme: detectTheme() },
      );
      const svgString = new XMLSerializer().serializeToString(svg);
      const blob = new Blob([svgString], {
        type: "image/svg+xml;charset=utf-8",
      });
      const filename = `${stemOf(tab.path) || "drawing"}.svg`;
      downloadBlob(blob, filename);
    } catch (err) {
      console.error("Failed to export SVG:", err);
    }
  }, [tab.path, sceneDataRef]);

  const handleExportPng = useCallback(async () => {
    try {
      const blob = await exportSceneToBlob(
        sceneDataRef.current.elements,
        sceneDataRef.current.appState,
        sceneDataRef.current.files,
        { background: "theme", theme: detectTheme() },
      );
      const filename = `${stemOf(tab.path) || "drawing"}.png`;
      downloadBlob(blob, filename);
    } catch (err) {
      console.error("Failed to export PNG:", err);
    }
  }, [tab.path, sceneDataRef]);

  const handleZoomToFit = useCallback(() => {
    if (
      apiRef.current &&
      typeof apiRef.current.scrollToContent === "function"
    ) {
      apiRef.current.scrollToContent(undefined, { fitToViewport: true });
    }
  }, []);

  const handleLoadLibraryFromUrl = useCallback(async () => {
    const url = window.prompt("Enter .excalidrawlib URL:");
    if (!url) return;
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const library = await response.json();
      const items = Array.isArray(library) ? library : library.items;
      if (!Array.isArray(items)) throw new Error("Invalid library format");
      if (apiRef.current?.updateLibrary) {
        await apiRef.current.updateLibrary({
          libraryItems: items,
          merge: true,
          prompt: false,
        });
      }
    } catch (err) {
      console.error("Failed to load library:", err);
      window.alert(
        `Failed to load library: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }, []);

  if (!isLoaded) {
    return (
      <div className="flex h-full w-full items-center justify-center text-[var(--sat-text-muted)] text-xs">
        Loading drawing…
      </div>
    );
  }

  return (
    <div className="relative flex flex-1 h-full w-full min-h-0 min-w-0 flex-col overflow-hidden bg-[var(--sat-surface-1,#121110)]">
      <DrawingHeaderActions
        viewMode={viewMode}
        onToggleViewMode={toggleViewMode}
        onExportSvg={handleExportSvg}
        onExportPng={handleExportPng}
        onZoomToFit={handleZoomToFit}
        onLoadLibraryFromUrl={handleLoadLibraryFromUrl}
      />

      {viewMode === "canvas" ? (
        <Suspense
          fallback={
            <div className="flex h-full w-full items-center justify-center text-[var(--sat-text-muted)] text-xs">
              Loading canvas…
            </div>
          }
        >
          <ExcalidrawWrapper
            initialData={initialData}
            onChange={onSceneChange}
            onApiReady={handleApiReady}
          />
        </Suspense>
      ) : (
        <div className="relative flex-1 w-full h-full p-4 overflow-auto">
          <Textarea
            aria-label="Raw Markdown editor"
            className="w-full h-full min-h-[400px] p-4 font-mono text-sm leading-relaxed rounded-lg border border-[var(--sat-layout-border,#27272a)] bg-[var(--sat-surface-2,#18181b)] text-[var(--sat-text-default,#fafafa)] resize-none outline-hidden focus:ring-1 focus:ring-[var(--sat-accent-primary,#f97316)]"
            value={rawMarkdown}
            onChange={(e) => setRawMarkdown(e.target.value)}
            spellCheck={false}
          />
        </div>
      )}
    </div>
  );
});
