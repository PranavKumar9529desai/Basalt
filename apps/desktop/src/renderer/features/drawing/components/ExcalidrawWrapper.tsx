import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Excalidraw } from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import "./drawing-chrome.css";
// Canvas-filter polyfill: importing this installs the
// strokeStyle/fillStyle interception that re-applies Excalidraw's dark-mode
// color mapping at `strokeStyle`/`fillStyle` set time instead of one CSS
// filter pass over the whole bitmap per frame. The render-phase flag sync
// (setDarkCanvasMapping) tells it when a dark surface is mounted so the
// detached per-element cache canvases map too.
import { setDarkCanvasMapping } from "../lib/darkCanvasColors";
import { notifyDrawingBenchReady } from "../lib/benchHook";
import type {
  AppState,
  BinaryFiles,
  ExcalidrawImperativeAPI,
  ExcalidrawProps,
} from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type {
  ExcalidrawAppStateStub,
  ExcalidrawElementStub,
  ExcalidrawSceneData,
} from "../types";
import { CANVAS_BG } from "../lib/scene";
import { detectTheme } from "../lib/export";
import { loadDefaultLibraries } from "../lib/defaultLibraries";
import { useViewServices } from "@workspace/views";
import { basaltNoteUri, notePathFromUri } from "@workspace/utils";
import { handleDrawingPaste } from "../lib/pasteImage";
import { DRAWING_WIKI_LINK_RE } from "../constants";

import type { FrameCamera } from "../transclusion/FrameNode";
import { TransclusionLayer } from "../transclusion/FrameNode";
import type { TransclusionFrame } from "../transclusion/types";
import {
  extractTransclusionFrames,
  formatTransclusionLink,
  parseTransclusionRef,
} from "../transclusion/types";

/**
 * Once per session: the first wrapper mount merges vendored shape packs
 * into Excalidraw's library; Excalidraw's own IndexedDB persistence keeps
 * them afterwards, so later mounts skip the merge.
 */
let librariesSeeded = false;

/**
 * Seed the library panel with the vendored shape packs. Never throws —
 * a broken pack must not stop the drawing from opening.
 */
export async function seedDefaultLibraries(
  api: Pick<ExcalidrawImperativeAPI, "updateLibrary">,
): Promise<void> {
  if (librariesSeeded) return;
  librariesSeeded = true;
  try {
    const libraryItems = loadDefaultLibraries();
    if (libraryItems.length > 0) {
      await api.updateLibrary({ libraryItems, merge: true, prompt: false });
    }
  } catch (err) {
    console.error("Failed to seed drawing libraries:", err);
  }
}

function scheduleSeedDefaultLibraries(
  api: Pick<ExcalidrawImperativeAPI, "updateLibrary">,
): void {
  if (librariesSeeded) return;
  const runner = () => {
    void seedDefaultLibraries(api);
  };
  if (typeof window !== "undefined" && typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(runner, { timeout: 2500 });
  } else {
    setTimeout(runner, 1200);
  }
}

/**
 * Decorate text elements whose content parses as a `[[wiki]]` link with a
 * clickable `element.link`. Pure function over the elements array — returns
 * the original array when nothing needs decorating.
 */
export function decorateWikiLinks(
  elements: readonly ExcalidrawElementStub[],
): readonly ExcalidrawElementStub[] {
  let changed = false;
  const next = elements.map((el) => {
    if (el.type !== "text" || typeof el.text !== "string") return el;
    const link = el.link as unknown;
    if (typeof link === "string" && link.length > 0) return el;
    const transclusion = parseTransclusionRef(el.text);
    if (transclusion) {
      changed = true;
      const existingCustom =
        typeof el.customData === "object" && el.customData !== null
          ? (el.customData as Record<string, unknown>)
          : {};
      return {
        ...el,
        link: formatTransclusionLink(transclusion),
        customData: {
          ...existingCustom,
          transclusion,
        },
      };
    }
    const match = DRAWING_WIKI_LINK_RE.exec(el.text);
    if (!match) return el;
    changed = true;
    return {
      ...el,
      link: basaltNoteUri(match[1].trim()),
    };
  });
  return changed ? next : elements;
}

export interface ExcalidrawWrapperProps {
  initialData: Partial<ExcalidrawSceneData> | null;
  onChange: (
    elements: readonly ExcalidrawElementStub[],
    appState: Partial<ExcalidrawAppStateStub>,
    files?: Record<string, unknown>,
  ) => void;
  onApiReady?: (api: ExcalidrawImperativeAPI) => void;
}

const UI_OPTIONS: ExcalidrawProps["UIOptions"] = {
  canvasActions: {
    loadScene: false,
    saveToActiveFile: false,
    toggleTheme: false,
    // The canvas background is transparent so the pane's theme-driven
    // surface shows through; a user-picked solid colour would break
    // that invariant (and fight Excalidraw's dark-mode colour filter).
    changeViewBackgroundColor: false,
  },
  welcomeScreen: false,
};

export const ExcalidrawWrapper = memo(function ExcalidrawWrapper({
  initialData,
  onChange,
  onApiReady,
}: ExcalidrawWrapperProps) {
  const [theme, setTheme] = useState<"light" | "dark">(detectTheme);
  const { readPasteImage, openNote, findLinkTarget, revealFolder } =
    useViewServices();
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const decoratingRef = useRef(false);
  const [frames, setFrames] = useState<readonly TransclusionFrame[]>(() =>
    extractTransclusionFrames(initialData?.elements ?? []),
  );
  const [camera, setCamera] = useState<FrameCamera>(() => ({
    scrollX: initialData?.appState?.scrollX ?? 0,
    scrollY: initialData?.appState?.scrollY ?? 0,
    zoom: initialData?.appState?.zoom?.value ?? 1,
  }));
  const loaderDeps = useMemo(() => ({ findLinkTarget }), [findLinkTarget]);

  /**
   * Paste fallback: Excalidraw's own clipboard paths run first and only call
   * `onPaste` when the event yielded no image. Pastes from sources that hand
   * over no `dataTransfer` file (a file manager, another app's image copy)
   * arrive that way, so `handleDrawingPaste` probes the OS clipboard via the
   * injected reader and re-injects the image as a synthetic paste into
   * Excalidraw's own handler.
   */
  const onPaste = useCallback<NonNullable<ExcalidrawProps["onPaste"]>>(
    async (pasteData, event) =>
      handleDrawingPaste({ event, pasteData, readPasteImage }),
    [readPasteImage],
  );

  const handleApiReady = useCallback(
    (api: ExcalidrawImperativeAPI) => {
      apiRef.current = api;
      scheduleSeedDefaultLibraries(api);
      onApiReady?.(api);
      if (import.meta.env.DEV || __VITE_BENCH__) {
        notifyDrawingBenchReady(api);
      }
    },
    [onApiReady],
  );

  const handleLinkOpen = useCallback(
    (element: Parameters<NonNullable<ExcalidrawProps["onLinkOpen"]>>[0]) => {
      const link = element.link;
      if (typeof link !== "string") return;
      const transclusion = parseTransclusionRef(link);
      if (transclusion) {
        const found = findLinkTarget(transclusion.notePath);
        if (found?.type === "folder") revealFolder(found.path);
        else openNote(found?.path ?? transclusion.notePath);
        return;
      }
      const target = notePathFromUri(link);
      if (target === null) return;
      const found = findLinkTarget(target);
      if (found?.type === "folder") revealFolder(found.path);
      else openNote(found?.path ?? target);
    },
    [findLinkTarget, openNote, revealFolder],
  );

  // File-tree drops arrive via shared/file-dnd at pointerup (the tree uses
  // a pointer-ghost drag, not native HTML5 DnD — see dispatchFileDrop).
  // Native drops (images) keep Excalidraw's built-in handler untouched.

  /**
   * Keep Excalidraw's theme (grid dots, element dark-filtering, chrome class)
   * in sync with Basalt's theme switches. The canvas background itself needs
   * no handling — it is transparent and shows the pane's theme-driven colour.
   */
  useEffect(() => {
    const el = document.documentElement;
    const observer = new MutationObserver(() => setTheme(detectTheme()));
    observer.observe(el, {
      attributes: true,
      attributeFilter: ["data-theme-mode"],
    });
    return () => observer.disconnect();
  }, []);
  // No unmount reset: StrictMode's simulated unmount fires cleanup between
  // the two mount passes, flipping the flag false while Excalidraw paints
  // real cache canvases. Every mounted wrapper re-syncs the flag each render
  // (light theme sets false), and with zero wrappers mounted nothing paints.

  const memoizedInitialData = useMemo(() => {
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
  }, [initialData, theme]);

  useEffect(() => {
    if (!(import.meta.env.DEV || __VITE_BENCH__)) return;
    if (!memoizedInitialData || !apiRef.current) return;
    const api = apiRef.current;
    const id = requestAnimationFrame(() => notifyDrawingBenchReady(api));
    return () => cancelAnimationFrame(id);
  }, [memoizedInitialData]);

  const handleChange = useCallback<NonNullable<ExcalidrawProps["onChange"]>>(
    (elements, appState, files) => {
      const stubs = elements as unknown as readonly ExcalidrawElementStub[];
      const decorated = decorateWikiLinks(stubs);
      if (decorated !== stubs && !decoratingRef.current) {
        decoratingRef.current = true;
        try {
          apiRef.current?.updateScene({
            elements: decorated as unknown as readonly ExcalidrawElement[],
            captureUpdate: "NEVER",
          });
        } finally {
          decoratingRef.current = false;
        }
      }
      const nextFrames = extractTransclusionFrames(decorated);
      setFrames((prev) => {
        if (
          prev.length === nextFrames.length &&
          prev.every(
            (f, i) =>
              f.id === nextFrames[i].id &&
              f.notePath === nextFrames[i].notePath &&
              f.subpath === nextFrames[i].subpath &&
              f.x === nextFrames[i].x &&
              f.y === nextFrames[i].y &&
              f.width === nextFrames[i].width &&
              f.height === nextFrames[i].height,
          )
        ) {
          return prev;
        }
        return nextFrames;
      });
      const nextScrollX = appState.scrollX ?? 0;
      const nextScrollY = appState.scrollY ?? 0;
      const nextZoom = appState.zoom?.value ?? 1;
      setCamera((prev) =>
        prev.scrollX === nextScrollX &&
        prev.scrollY === nextScrollY &&
        prev.zoom === nextZoom
          ? prev
          : { scrollX: nextScrollX, scrollY: nextScrollY, zoom: nextZoom },
      );
      onChange(
        decorated,
        appState as unknown as Partial<ExcalidrawAppStateStub>,
        files as unknown as Record<string, unknown>,
      );
    },
    [onChange],
  );

  // Render-phase sync — MUST run before Excalidraw's subtree paints: its
  // detached per-element cache canvases are (re)generated inside the render
  // commit, before any effect runs, and repaint whenever the theme flips.
  // Idempotent, so StrictMode double-render is harmless.
  setDarkCanvasMapping(theme === "dark");

  return (
    <div className="basalt-drawing relative w-full h-full overflow-hidden">
      <Excalidraw
        excalidrawAPI={handleApiReady}
        initialData={memoizedInitialData}
        theme={theme}
        onPaste={onPaste}
        onChange={handleChange}
        onLinkOpen={handleLinkOpen}
        UIOptions={UI_OPTIONS}
      />
      <TransclusionLayer
        frames={frames}
        camera={camera}
        loaderDeps={loaderDeps}
        onOpenNote={openNote}
      />
    </div>
  );
});
