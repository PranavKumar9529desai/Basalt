import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Excalidraw } from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import "./components/drawing-chrome.css";
import type {
  AppState,
  BinaryFiles,
  ExcalidrawImperativeAPI,
  ExcalidrawProps,
} from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { EndpointTables } from "@workspace/platform";
import type {
  ExcalidrawAppStateStub,
  ExcalidrawElementStub,
  ExcalidrawSceneData,
} from "./types";
import type { DrawingNativeViewServices } from "./viewTypes";
import {
  currentDrawingMountScope,
  markDrawingReadyStage,
  notifyDrawingBenchReady,
} from "./lib/benchHook";
import {
  acquireDarkCanvasColors,
  releaseDarkCanvasColors,
  setDarkCanvasMapping,
} from "./lib/darkCanvasColors";
import { scheduleDefaultLibrarySeed } from "./lib/defaultLibraries";
import { decorateWikiLinks } from "./lib/decorateWikiLinks";
import { handleDrawingPaste } from "./lib/pasteImage";
import { CANVAS_BG } from "./lib/scene";
import {
  extractTransclusionFrames,
  parseTransclusionRef,
  type TransclusionFrame,
} from "./transclusion/types";
import type { TransclusionLoaderDeps } from "./transclusion/loader";
import {
  mountTransclusionLayer,
  type FrameCamera,
  type TransclusionLayerHandle,
} from "./transclusion/transclusionLayer";
import { notePathFromUri } from "@workspace/utils/pure";

export { decorateWikiLinks } from "./lib/decorateWikiLinks";

const EMPTY_PASTE_IMAGE = async () => null;

export const UI_OPTIONS: ExcalidrawProps["UIOptions"] = Object.freeze({
  canvasActions: {
    loadScene: false,
    saveToActiveFile: false,
    toggleTheme: false,
    changeViewBackgroundColor: false,
  },
  welcomeScreen: false,
});

export interface DrawingLinkOpenDeps {
  readonly openNote?: (
    path: string,
    options?: Parameters<NonNullable<DrawingNativeViewServices["openNote"]>>[1],
  ) => Promise<string | null>;
  readonly findLinkTarget?: DrawingNativeViewServices["findLinkTarget"];
  readonly revealFolder?: DrawingNativeViewServices["revealFolder"];
  readonly sourcePath?: string;
}

export function handleLinkOpen(
  element: { readonly link?: unknown },
  deps: DrawingLinkOpenDeps,
): void {
  const link = element.link;
  if (typeof link !== "string") return;
  const transclusion = parseTransclusionRef(link);
  if (transclusion) {
    const found = deps.findLinkTarget?.(transclusion.notePath, deps.sourcePath);
    if (found?.type === "folder") deps.revealFolder?.(found.path);
    else void deps.openNote?.(found?.path ?? transclusion.notePath);
    return;
  }
  const target = notePathFromUri(link);
  if (target === null) return;
  const found = deps.findLinkTarget?.(target, deps.sourcePath);
  if (found?.type === "folder") deps.revealFolder?.(found.path);
  else void deps.openNote?.(found?.path ?? target);
}

export interface MountExcalidrawOptions {
  readonly containerEl: HTMLElement;
  readonly initialData: Partial<ExcalidrawSceneData> | null;
  readonly sourcePath: string;
  readonly theme: "light" | "dark";
  readonly sceneEpoch?: number;
  readonly services?: DrawingNativeViewServices;
  readonly queries?: EndpointTables["queries"];
  readonly onChange: (
    elements: readonly ExcalidrawElementStub[],
    appState: Partial<ExcalidrawAppStateStub>,
    files?: Record<string, unknown>,
  ) => void;
  readonly onApiReady?: (api: ExcalidrawImperativeAPI) => void;
}

export interface ExcalidrawUpdate {
  readonly initialData?: Partial<ExcalidrawSceneData> | null;
  readonly theme?: "light" | "dark";
  readonly sceneEpoch?: number;
}

export interface ExcalidrawMountHandle {
  readonly element: HTMLDivElement;
  update(next: ExcalidrawUpdate): void;
  getApi(): ExcalidrawImperativeAPI | null;
  dispose(): void;
}

export function mountExcalidraw(
  options: MountExcalidrawOptions,
): ExcalidrawMountHandle {
  const wrapper = document.createElement("div");
  wrapper.className =
    "basalt-drawing relative w-full h-full overflow-hidden";
  const hostEl = document.createElement("div");
  hostEl.className = "drawing-excalidraw-mount";
  wrapper.appendChild(hostEl);
  options.containerEl.appendChild(wrapper);

  const services = options.services ?? {};
  const readPasteImage = services.readPasteImage ?? EMPTY_PASTE_IMAGE;
  const openNote = services.openNote;
  const findLinkTarget = services.findLinkTarget;
  const revealFolder = services.revealFolder;

  let initialData = options.initialData;
  let theme = options.theme;
  let sceneEpoch = options.sceneEpoch ?? 0;
  let sourcePath = options.sourcePath;
  let api: ExcalidrawImperativeAPI | null = null;
  let root: Root | null = null;
  let disposed = false;
  let decorating = false;
  let firstPaintSignaled = false;

  const queries = options.queries;
  const readNote = queries
    ? (path: string) =>
        queries.open_note({ path }).then((result) => {
          if (!result.ok) throw new Error(result.error.message);
          return result.value;
        })
    : undefined;
  const loaderDeps: TransclusionLoaderDeps = {
    findLinkTarget,
    sourcePath,
    readNote,
  };

  let frames: readonly TransclusionFrame[] = extractTransclusionFrames(
    initialData?.elements ?? [],
  );
  let camera: FrameCamera = {
    scrollX: initialData?.appState?.scrollX ?? 0,
    scrollY: initialData?.appState?.scrollY ?? 0,
    zoom: initialData?.appState?.zoom?.value ?? 1,
  };
  const openNoteFromFrame = (path: string): void => {
    void openNote?.(path);
  };
  const transclusion: TransclusionLayerHandle = mountTransclusionLayer(
    wrapper,
    {
      frames,
      camera,
      loaderDeps,
      onOpenNote: openNoteFromFrame,
    },
  );

  const scope = currentDrawingMountScope();
  markDrawingReadyStage("wrapperChunkLoad", scope);

  const signalBenchReady = (
    nextApi: ExcalidrawImperativeAPI | null,
    elements: readonly unknown[],
  ): void => {
    if (!(import.meta.env.DEV || __VITE_BENCH__) || !nextApi) return;
    notifyDrawingBenchReady(nextApi, scope);
    if (elements.length === 0 || firstPaintSignaled) return;
    firstPaintSignaled = true;
    const markPaint = () => markDrawingReadyStage("firstPaint", scope);
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(markPaint);
    } else {
      markPaint();
    }
  };

  const onPaste: NonNullable<ExcalidrawProps["onPaste"]> = async (
    pasteData,
    event,
  ) => handleDrawingPaste({ event, pasteData, readPasteImage });

  const handleApiReady = (nextApi: ExcalidrawImperativeAPI): void => {
    api = nextApi;
    scheduleDefaultLibrarySeed(nextApi);
    options.onApiReady?.(nextApi);
    signalBenchReady(nextApi, nextApi.getSceneElements());
  };

  const handleLinkOpenCallback: NonNullable<ExcalidrawProps["onLinkOpen"]> = (
    element,
  ) => {
    handleLinkOpen(element, {
      findLinkTarget,
      openNote,
      revealFolder,
      sourcePath,
    });
  };

  const handleChange: NonNullable<ExcalidrawProps["onChange"]> = (
    elements,
    appState,
    files,
  ) => {
    if (disposed) return;
    const stubs = elements as unknown as readonly ExcalidrawElementStub[];
    const decorated = decorateWikiLinks(stubs);
    if (decorated !== stubs && !decorating) {
      decorating = true;
      try {
        api?.updateScene({
          elements: decorated as unknown as readonly ExcalidrawElement[],
          captureUpdate: "NEVER",
        });
      } finally {
        decorating = false;
      }
    }
    frames = extractTransclusionFrames(decorated);
    camera = {
      scrollX: appState.scrollX ?? 0,
      scrollY: appState.scrollY ?? 0,
      zoom: appState.zoom?.value ?? 1,
    };
    transclusion.update({
      frames,
      camera,
      loaderDeps,
      onOpenNote: openNoteFromFrame,
    });
    options.onChange(
      decorated,
      appState as unknown as Partial<ExcalidrawAppStateStub>,
      files as unknown as Record<string, unknown>,
    );
    signalBenchReady(api, stubs);
  };

  const buildInitialData = () => {
    if (!initialData) return null;
    return {
      elements: initialData.elements as unknown as readonly ExcalidrawElement[],
      appState: {
        ...initialData.appState,
        theme,
        viewBackgroundColor: CANVAS_BG,
      } as unknown as Partial<AppState>,
      files: initialData.files as unknown as BinaryFiles,
    };
  };

  const renderRoot = (): void => {
    if (disposed || !root) return;
    setDarkCanvasMapping(theme === "dark");
    root.render(
      createElement(Excalidraw, {
        key: sceneEpoch,
        excalidrawAPI: handleApiReady,
        initialData: buildInitialData(),
        theme,
        onPaste,
        onChange: handleChange,
        onLinkOpen: handleLinkOpenCallback,
        UIOptions: UI_OPTIONS,
      } as ExcalidrawProps & { key: number }),
    );
  };

  acquireDarkCanvasColors();
  root = createRoot(hostEl);
  renderRoot();

  return {
    element: wrapper,
    update(next) {
      if (disposed) return;
      let resetScene = false;
      if (
        next.initialData !== undefined &&
        next.initialData !== initialData
      ) {
        initialData = next.initialData;
        resetScene = true;
      }
      if (next.theme !== undefined) theme = next.theme;
      if (next.sceneEpoch !== undefined && next.sceneEpoch !== sceneEpoch) {
        sceneEpoch = next.sceneEpoch;
        resetScene = true;
      }
      if (resetScene) {
        frames = extractTransclusionFrames(initialData?.elements ?? []);
        camera = {
          scrollX: initialData?.appState?.scrollX ?? 0,
          scrollY: initialData?.appState?.scrollY ?? 0,
          zoom: initialData?.appState?.zoom?.value ?? 1,
        };
        transclusion.update({
          frames,
          camera,
          loaderDeps,
          onOpenNote: openNoteFromFrame,
        });
      }
      renderRoot();
    },
    getApi() {
      return api;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      transclusion.destroy();
      root?.unmount();
      root = null;
      api = null;
      wrapper.remove();
      releaseDarkCanvasColors();
    },
  };
}
