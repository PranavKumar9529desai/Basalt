import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { Excalidraw } from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import "./drawing-chrome.css";
// WebKit canvas-filter polyfill: re-applies Excalidraw's dark-mode image
// counter-invert (@excalidraw/excalidraw 0.18.1 relies on ctx.filter, which
// is silently disabled in WebKitGTK/WKWebView — images render as negatives).
// No-op on Chromium, where the native filter works.
import "../lib/canvasFilterShim";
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
import { useLeafServices } from "@workspace/views";
import { handleDrawingPaste } from "../lib/pasteImage";

export interface ExcalidrawWrapperProps {
  initialData: Partial<ExcalidrawSceneData> | null;
  onChange: (
    elements: readonly ExcalidrawElementStub[],
    appState: Partial<ExcalidrawAppStateStub>,
    files?: Record<string, unknown>,
  ) => void;
  onApiReady?: (api: ExcalidrawImperativeAPI) => void;
}

/** Detect light/dark from the document's data-theme attribute. */
function detectTheme(): "light" | "dark" {
  if (typeof document === "undefined") return "dark";
  const t = document.documentElement.dataset.theme ?? "";
  if (["light", "latte", "solarized-light"].some((l) => t.includes(l)))
    return "light";
  if (t) return "dark";
  return window.matchMedia("(prefers-color-scheme: light)").matches
    ? "light"
    : "dark";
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
  const { readPasteImage } = useLeafServices();

  /**
   * Paste fallback: Excalidraw's own clipboard paths run first and only call
   * `onPaste` when the event yielded no image. On WebKitGTK the paste
   * dataTransfer omits images (WebKit bug 218519); `handleDrawingPaste` then
   * probes the OS clipboard via the injected reader and re-injects the image
   * as a synthetic paste into Excalidraw's own handler.
   */
  const onPaste = useCallback<NonNullable<ExcalidrawProps["onPaste"]>>(
    async (pasteData, event) =>
      handleDrawingPaste({ event, pasteData, readPasteImage }),
    [readPasteImage],
  );

  /**
   * Keep Excalidraw's theme (grid dots, element dark-filtering, chrome class)
   * in sync with Basalt's theme switches. The canvas background itself needs
   * no handling — it is transparent and shows the pane's theme-driven colour.
   */
  useEffect(() => {
    const el = document.documentElement;
    const observer = new MutationObserver(() => setTheme(detectTheme()));
    observer.observe(el, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);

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

  const handleChange = useCallback<NonNullable<ExcalidrawProps["onChange"]>>(
    (elements, appState, files) => {
      onChange(
        elements as unknown as readonly ExcalidrawElementStub[],
        appState as unknown as Partial<ExcalidrawAppStateStub>,
        files as unknown as Record<string, unknown>,
      );
    },
    [onChange],
  );

  return (
    <div className="basalt-drawing relative w-full h-full overflow-hidden">
      <Excalidraw
        excalidrawAPI={onApiReady}
        initialData={memoizedInitialData}
        theme={theme}
        onPaste={onPaste}
        onChange={handleChange}
        UIOptions={UI_OPTIONS}
      />
    </div>
  );
});
