import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef } from "react";
import { getViewServices, type ViewProps } from "@workspace/views";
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
import { Button } from "@workspace/ui/components/ui/button";
import { Textarea } from "@workspace/ui/components/ui/textarea";

const ExcalidrawWrapper = lazy(() =>
  import("./ExcalidrawWrapper").then((m) => ({ default: m.ExcalidrawWrapper })),
);

interface DrawingViewportState {
  scrollX: number;
  scrollY: number;
  zoom: { value: number };
}

function viewportFromViewState(viewState: unknown): DrawingViewportState | null {
  if (
    viewState &&
    typeof viewState === "object" &&
    "type" in viewState &&
    viewState.type === "drawing" &&
    "scrollX" in viewState &&
    typeof viewState.scrollX === "number" &&
    "scrollY" in viewState &&
    typeof viewState.scrollY === "number" &&
    "zoom" in viewState &&
    typeof viewState.zoom === "number"
  ) {
    return {
      scrollX: viewState.scrollX,
      scrollY: viewState.scrollY,
      zoom: { value: viewState.zoom },
    };
  }
  return null;
}

export const DrawingView = memo(function DrawingView({ tab }: ViewProps) {
  const {
    isLoaded,
    hasConflict,
    sceneEpoch,
    viewMode,
    initialData,
    rawMarkdown,
    sceneDataRef,
    onSceneChange,
    setRawMarkdown,
    toggleViewMode,
    resolveConflictKeepMine,
    resolveConflictReload,
  } = useDrawingState({ tab });

  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);

  // StrictMode double-mount: each mount replaces the latch; cleanup nulls
  // it so a stale api from a torn-down leaf can't satisfy a bench poll.
  useEffect(() => () => setActiveDrawing(null), []);

  const viewportRef = useRef<{
    tabId: string;
    viewport: DrawingViewportState | null;
  }>({
    tabId: tab.id,
    viewport: viewportFromViewState(tab.viewState),
  });
  if (viewportRef.current.tabId !== tab.id) {
    viewportRef.current = {
      tabId: tab.id,
      viewport: viewportFromViewState(tab.viewState),
    };
  }
  const initialDataWithViewport = useMemo(() => {
    if (!initialData) return null;
    const viewport = viewportRef.current.viewport;
    if (!viewport) return initialData;
    return {
      ...initialData,
      appState: {
        ...initialData.appState,
        scrollX: viewport.scrollX,
        scrollY: viewport.scrollY,
        zoom: viewport.zoom,
      },
    };
  }, [initialData]);

  const handleApiReady = useCallback((api: ExcalidrawImperativeAPI) => {
    apiRef.current = api;
    setActiveDrawing(api);
  }, []);

  useEffect(() => {
    return getViewServices()?.viewStates?.register(tab.id, {
      getViewState: () => {
        const appState = apiRef.current?.getAppState();
        if (!appState) return null;
        return {
          type: "drawing",
          scrollX: appState.scrollX,
          scrollY: appState.scrollY,
          zoom: appState.zoom.value,
        };
      },
    }).dispose;
  }, [tab.id]);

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
    apiRef.current?.scrollToContent?.(undefined, { fitToViewport: true });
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
      await apiRef.current?.updateLibrary?.({
        libraryItems: items,
        merge: true,
        prompt: false,
      });
    } catch (err) {
      console.error("Failed to load library:", err);
      window.alert(
        `Failed to load library: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }, []);

  if (!isLoaded) {
    return (
      <div className="flex h-full w-full items-center justify-center text-[var(--sat-text-muted)] sat-type-compact">
        Loading drawing…
      </div>
    );
  }

  return (
    <div className="relative flex flex-1 h-full w-full min-h-0 min-w-0 flex-col overflow-hidden bg-[var(--sat-surface-1)]">
      {hasConflict && (
        <div className="flex items-center gap-3 px-3 py-2 bg-[color-mix(in_srgb,var(--sat-state-danger) 18%,transparent)] border-b border-[var(--sat-state-danger)] sat-type-body text-[var(--sat-text-primary)] shrink-0">
          <span className="flex-1 sat-type-compact leading-snug">
            File changed externally. Keep your edits or reload from disk?
          </span>
          <Button
            type="button"
            size="xs"
            onClick={() => void resolveConflictKeepMine()}
            className="bg-[var(--sat-state-danger)] text-[var(--sat-text-inverse)] hover:opacity-90 border-transparent"
          >
            Keep mine
          </Button>
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => void resolveConflictReload()}
            className="bg-[var(--sat-surface-2)] border-[var(--sat-layout-border)] hover:bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)]"
          >
            Reload from disk
          </Button>
        </div>
      )}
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
            <div className="flex h-full w-full items-center justify-center text-[var(--sat-text-muted)] sat-type-compact">
              Loading canvas…
            </div>
          }
        >
          <ExcalidrawWrapper
            key={`${tab.id}:${sceneEpoch ?? 0}`}
            initialData={initialDataWithViewport}
            onChange={onSceneChange}
            onApiReady={handleApiReady}
          />
        </Suspense>
      ) : (
        <div className="relative flex-1 w-full h-full p-4 overflow-auto">
          <Textarea
            aria-label="Raw Markdown editor"
            className="w-full h-full min-h-[400px] p-4 font-mono sat-type-body leading-relaxed rounded-lg border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] text-[var(--sat-text-primary)] resize-none outline-hidden focus:ring-1 focus:ring-[var(--sat-control-focus-ring)]"
            value={rawMarkdown}
            onChange={(e) => setRawMarkdown(e.target.value)}
            spellCheck={false}
          />
        </div>
      )}
    </div>
  );
});
