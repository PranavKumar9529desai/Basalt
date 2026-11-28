import { useCallback, useEffect, useRef, useState } from "react";
import { expectSuccess, queries } from "@workspace/platform";
import {
  currentDrawingMountScope,
  markDrawingReadyStage,
  runDrawingSpan,
} from "../lib/benchHook";
import { useDebouncedDocument, type ViewTabInfo } from "@workspace/views";
import type {
  DrawingViewMode,
  ExcalidrawAppStateStub,
  ExcalidrawElementStub,
  ExcalidrawSceneData,
} from "../types";
import {
  CANVAS_BG,
  isSceneDirty,
  makeEmptySceneJson,
  type SceneSnapshot,
} from "../lib/scene";

export interface UseDrawingStateOptions {
  tab: ViewTabInfo;
}

const EMPTY_SCENE: SceneSnapshot = {
  elements: [],
  appState: {},
  files: {},
};

/** The hybrid save payload: raw-markdown mode writes text, canvas mode writes JSON. */
interface DrawingSavePayload {
  dataJson: string;
  rawMarkdown: string | null;
}

/**
 * Drawing load + autosave — the `useCanvasPersistence` policy (ADR-028) in
 * `useDebouncedDocument`; this hook supplies the drawing-shaped callbacks:
 * the viewMode-conditional payload and the scene-aware load with fallback.
 */
export function useDrawingState({ tab }: UseDrawingStateOptions) {
  const [viewMode, setViewMode] = useState<DrawingViewMode>("canvas");
  const [initialData, setInitialData] =
    useState<Partial<ExcalidrawSceneData> | null>(null);
  const [rawMarkdown, setRawMarkdownState] = useState("");

  const sceneDataRef = useRef<SceneSnapshot>(EMPTY_SCENE);

  /** Build the scene JSON payload for save/serialize calls. */
  const buildSceneJson = useCallback((): string => {
    const cleanElements = sceneDataRef.current.elements.filter(
      (e) => !e.isDeleted,
    );
    return JSON.stringify({
      type: "excalidraw",
      version: 2,
      source: "basalt",
      elements: cleanElements,
      appState: {
        viewBackgroundColor: CANVAS_BG,
        gridSize: sceneDataRef.current.appState.gridSize ?? 20,
      },
      files: sceneDataRef.current.files,
    });
  }, []);

  const { isLoaded, markLoaded, saveNow, triggerSave } =
    useDebouncedDocument<DrawingSavePayload>({
      tab,
      debounceMs: 400,
      serialize: () => ({
        dataJson: viewMode === "raw" ? "" : buildSceneJson(),
        rawMarkdown: viewMode === "raw" ? rawMarkdown : null,
      }),
      persist: ({ dataJson, rawMarkdown: raw }) =>
        queries
          .save_drawing({
            path: tab.path,
            data_json: dataJson,
            raw_markdown: raw,
          })
          .then(expectSuccess),
    });

  /** Load drawing on mount or path change. */
  useEffect(() => {
    let isCancelled = false;

    async function load() {
      const fallback = (): Partial<ExcalidrawSceneData> => {
        let empty: Partial<ExcalidrawSceneData>;
        try {
          empty = JSON.parse(makeEmptySceneJson());
        } catch {
          empty = EMPTY_SCENE;
        }
        sceneDataRef.current = {
          elements: (empty.elements || []).filter((e) => !e.isDeleted),
          appState: empty.appState || {},
          files: empty.files || {},
        };
        return sceneDataRef.current;
      };

      try {
        const payload = await queries
          .read_drawing({
            path: tab.path,
          })
          .then(expectSuccess);
        if (isCancelled) return;

        let scene: Partial<ExcalidrawSceneData>;
        try {
          scene = runDrawingSpan("JSON.parse", () =>
            JSON.parse(payload.data_json),
          );
        } catch {
          scene = fallback();
        }

        sceneDataRef.current = {
          elements: (scene.elements || []).filter((e) => !e.isDeleted),
          appState: {
            ...scene.appState,
            viewBackgroundColor: CANVAS_BG,
          },
          files: scene.files || {},
        };
        setInitialData(sceneDataRef.current);
        setRawMarkdownState(payload.raw_markdown);
        markLoaded(tab.path);
        markDrawingReadyStage("ipcRead", currentDrawingMountScope());
      } catch (err) {
        console.error("Failed to load drawing:", err);
        if (isCancelled) return;
        fallback();
        setInitialData(sceneDataRef.current);
        setRawMarkdownState("");
        markLoaded(tab.path);
        markDrawingReadyStage("ipcRead", currentDrawingMountScope());
      }
    }

    void load();

    return () => {
      isCancelled = true;
    };
  }, [tab.path, markLoaded]);

  /** Handle scene mutation from Excalidraw onChange. */
  const onSceneChange = useCallback(
    (
      elements: readonly ExcalidrawElementStub[],
      appState: Partial<ExcalidrawAppStateStub>,
      files?: Record<string, unknown>,
    ) => {
      const next: SceneSnapshot = {
        elements,
        appState,
        files: files || sceneDataRef.current.files,
      };
      const dirty = isSceneDirty(sceneDataRef.current, next);
      sceneDataRef.current = next;
      if (dirty) triggerSave();
    },
    [triggerSave],
  );

  /** Handle raw markdown edits. */
  const setRawMarkdown = useCallback(
    (newMarkdown: string) => {
      setRawMarkdownState(newMarkdown);
      triggerSave();
    },
    [triggerSave],
  );

  /** Toggle between Canvas mode and Raw Markdown mode. */
  const toggleViewMode = useCallback(async () => {
    if (viewMode === "canvas") {
      // Canvas → raw: ask Rust to serialize the scene into the hybrid format.
      try {
        const generated = await queries
          .serialize_drawing({
            data_json: buildSceneJson(),
            existing_markdown: rawMarkdown,
          })
          .then(expectSuccess);
        setRawMarkdownState(generated);
        setViewMode("raw");
      } catch (err) {
        console.error("Failed to serialize drawing markdown:", err);
      }
    } else {
      // Raw → canvas: ask Rust to parse the markdown back into a scene.
      try {
        const parsed = await queries
          .parse_drawing({
            content: rawMarkdown,
          })
          .then(expectSuccess);
        const scene = JSON.parse(
          parsed.data_json,
        ) as Partial<ExcalidrawSceneData>;
        const elements = (scene.elements || []).filter((e) => !e.isDeleted);
        sceneDataRef.current = {
          elements,
          appState: scene.appState || {},
          files: scene.files || {},
        };
        setInitialData(sceneDataRef.current);
        setViewMode("canvas");
      } catch (err) {
        console.error("Failed to parse drawing data from raw markdown:", err);
      }
    }
  }, [viewMode, rawMarkdown, buildSceneJson]);

  return {
    isLoaded,
    viewMode,
    initialData,
    rawMarkdown,
    sceneDataRef,
    onSceneChange,
    setRawMarkdown,
    saveNow,
    toggleViewMode,
  };
}
