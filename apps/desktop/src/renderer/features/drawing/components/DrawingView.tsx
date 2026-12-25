import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef } from "react";
import { getViewServices, type ViewProps } from "@workspace/views";
import { DocumentConflictBanner } from "@workspace/views/react";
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

  const docKey = `${tab.id}:${tab.path}:${tab.docEpoch ?? 0}`;
  const viewportRef = useRef<{
    docKey: string;
    viewport: DrawingViewportState | null;
  }>({
    docKey,
    viewport: viewportFromViewState(tab.viewState),
  });
  if (viewportRef.current.docKey !== docKey) {
    viewportRef.current = {
      docKey,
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

  const docRef = useRef({
    path: tab.path,
    docEpoch: tab.docEpoch,
    prevPath: tab.path,
  });
  if (docRef.current.docEpoch !== tab.docEpoch) {
    docRef.current = {
      prevPath: docRef.current.path,
      path: tab.path,
      docEpoch: tab.docEpoch,
    };
  } else if (docRef.current.path !== tab.path) {
    docRef.current = { ...docRef.current, path: tab.path };
  }
  useEffect(() => {
    const viewStates = getViewServices()?.viewStates;
    const providerEpoch = docRef.current.docEpoch;
    const reg = viewStates?.register(tab.id, {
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
    });
    return () => {
      const current = docRef.current;
      const targetPath =
        current.docEpoch !== providerEpoch ? current.prevPath : current.path;
      viewStates?.harvestToPath(tab.id, targetPath);
      reg?.dispose();
    };
  }, [tab.id, tab.docEpoch]);

  const handleExportSvg = useCallback(async () => {
    try {
      const svg = await exportSceneToSvg(
        sceneDataRef.current.elements,
        sceneDataRef.current.appState,
        sceneDataRef.current.files,
        {
          background: "theme",
          theme: detectTheme(),
          // Transclusions inside the drawing resolve relative to the drawing
          // itself, exactly as they did on screen.
          transclusionDeps: {
            findLinkTarget: getViewServices()?.findLinkTarget,
            sourcePath: tab.path,
          },
        },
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
        {
          background: "theme",
          theme: detectTheme(),
          transclusionDeps: {
            findLinkTarget: getViewServices()?.findLinkTarget,
            sourcePath: tab.path,
          },
        },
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
        <DocumentConflictBanner
          onKeepMine={resolveConflictKeepMine}
          onReload={resolveConflictReload}
        />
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
            sourcePath={tab.path}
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
