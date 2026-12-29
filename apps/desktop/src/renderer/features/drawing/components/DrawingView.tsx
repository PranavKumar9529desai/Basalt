import {
  lazy,
  memo,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ViewTabInfo } from "@workspace/app-api";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useDrawingState } from "../hooks/useDrawingState";
import { DrawingHeaderActions } from "./DrawingHeaderActions";
import { clearActiveDrawing, setActiveDrawing } from "../lib/activeDrawing";
import {
  acquireDarkCanvasColors,
  releaseDarkCanvasColors,
} from "../lib/darkCanvasColors";
import {
  DrawingActionBanner,
  DrawingConflictBanner,
  DrawingOverlayPortal,
  type DrawingViewContextValue,
} from "../lib/drawingViewContext";

import {
  detectTheme,
  downloadBlob,
  exportSceneToBlob,
  exportSceneToSvg,
} from "../lib/export";
import { stemOf } from "@workspace/ui";
import { VendorTextarea as Textarea } from "../lib/vendorUi";

const ExcalidrawWrapper = lazy(() =>
  import("./ExcalidrawWrapper").then((m) => ({ default: m.ExcalidrawWrapper })),
);

interface DrawingViewportState {
  scrollX: number;
  scrollY: number;
  zoom: { value: number };
}

export interface DrawingViewProps {
  readonly tab: ViewTabInfo;
  readonly leafId: string;
  readonly app?: unknown;
  readonly viewContext?: DrawingViewContextValue;
  readonly overlayHostEl?: HTMLElement | null;
  readonly isVisible?: boolean;
  readonly onOverlayStateChange?: (
    overlayId: string,
    open: boolean,
    onEscape?: () => void,
  ) => void;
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

export const DrawingView = memo(function DrawingView({
  tab,
  leafId,
  viewContext,
  overlayHostEl,
  isVisible = true,
  onOverlayStateChange,
}: DrawingViewProps) {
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
  } = useDrawingState({ tab, viewContext });

  const [actionBanner, setActionBanner] = useState<{
    message: string;
    tone: "info" | "error";
  } | null>(null);
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);

  useEffect(() => {
    const api = apiRef.current;
    if (!api) return;
    if (isVisible) {
      setActiveDrawing(api);
    } else {
      clearActiveDrawing(api);
    }
  }, [isVisible]);

  useEffect(() => {
    acquireDarkCanvasColors();
    return () => {
      releaseDarkCanvasColors();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (apiRef.current) clearActiveDrawing(apiRef.current);
    };
  }, []);

  useEffect(() => {
    onOverlayStateChange?.("conflict-banner", hasConflict && isVisible);
  }, [hasConflict, isVisible, onOverlayStateChange]);

  useEffect(() => {
    onOverlayStateChange?.(
      "action-banner",
      Boolean(actionBanner) && isVisible,
      () => setActionBanner(null),
    );
  }, [actionBanner, isVisible, onOverlayStateChange]);

  useEffect(() => {
    return () => {
      onOverlayStateChange?.("conflict-banner", false);
      onOverlayStateChange?.("action-banner", false);
    };
  }, [onOverlayStateChange]);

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

  const handleApiReady = useCallback(
    (api: ExcalidrawImperativeAPI) => {
      apiRef.current = api;
      if (isVisible) setActiveDrawing(api);
    },
    [isVisible],
  );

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
  const injectedViewStates = viewContext?.viewStates;
  useEffect(() => {
    const viewStates = injectedViewStates;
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
  }, [injectedViewStates, tab.id, tab.docEpoch]);

  const findLinkTarget = viewContext?.findLinkTarget;
  const showNotice = viewContext?.showNotice;

  const handleExportSvg = useCallback(async () => {
    try {
      const svg = await exportSceneToSvg(
        sceneDataRef.current.elements,
        sceneDataRef.current.appState,
        sceneDataRef.current.files,
        {
          background: "theme",
          theme: detectTheme(),
          transclusionDeps: {
            findLinkTarget,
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
      const message = `Failed to export SVG: ${err instanceof Error ? err.message : String(err)}`;
      setActionBanner({ message, tone: "error" });
      showNotice?.(message);
    }
  }, [tab.path, sceneDataRef, findLinkTarget, showNotice]);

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
            findLinkTarget,
            sourcePath: tab.path,
          },
        },
      );
      const filename = `${stemOf(tab.path) || "drawing"}.png`;
      downloadBlob(blob, filename);
    } catch (err) {
      console.error("Failed to export PNG:", err);
      const message = `Failed to export PNG: ${err instanceof Error ? err.message : String(err)}`;
      setActionBanner({ message, tone: "error" });
      showNotice?.(message);
    }
  }, [tab.path, sceneDataRef, findLinkTarget, showNotice]);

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
      const message = `Failed to load library: ${err instanceof Error ? err.message : String(err)}`;
      setActionBanner({ message, tone: "error" });
      showNotice?.(message);
    }
  }, [showNotice]);

  const headerActions = (
    <DrawingHeaderActions
      viewMode={viewMode}
      onToggleViewMode={toggleViewMode}
      onExportSvg={handleExportSvg}
      onExportPng={handleExportPng}
      onZoomToFit={handleZoomToFit}
      onLoadLibraryFromUrl={handleLoadLibraryFromUrl}
    />
  );

  if (!isLoaded) {
    return (
      <div className="flex h-full w-full items-center justify-center text-[var(--sat-text-muted)] sat-type-compact">
        Loading drawing…
      </div>
    );
  }

  return (
    <div className="relative flex flex-1 h-full w-full min-h-0 min-w-0 flex-col overflow-hidden bg-[var(--sat-surface-1)]">
      {(hasConflict || actionBanner) && (
        <DrawingOverlayPortal
          overlayHostEl={overlayHostEl}
          leafId={leafId}
          layer="banner"
          isVisible={isVisible}
        >
          {hasConflict && (
            <DrawingConflictBanner
              onKeepMine={resolveConflictKeepMine}
              onReload={resolveConflictReload}
            />
          )}
          {actionBanner && (
            <DrawingActionBanner
              message={actionBanner.message}
              tone={actionBanner.tone}
              onDismiss={() => setActionBanner(null)}
            />
          )}
        </DrawingOverlayPortal>
      )}

      {overlayHostEl ? (
        <DrawingOverlayPortal
          overlayHostEl={overlayHostEl}
          leafId={leafId}
          layer="action"
          isVisible={isVisible}
        >
          {headerActions}
        </DrawingOverlayPortal>
      ) : (
        headerActions
      )}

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
            viewContext={viewContext}
            isVisible={isVisible}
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
