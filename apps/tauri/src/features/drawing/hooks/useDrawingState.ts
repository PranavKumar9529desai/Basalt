import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useDebouncedDocument, type LeafTabInfo } from "@workspace/views";
import type {
  DrawingPayload,
  DrawingViewMode,
  ExcalidrawAppStateStub,
  ExcalidrawElementStub,
  ExcalidrawSceneData,
} from "../types";
import {
  CANVAS_BG,
  haveElementsChanged,
  haveFilesChanged,
  makeEmptySceneJson,
} from "../lib/scene";

export interface UseDrawingStateOptions {
  tab: LeafTabInfo;
}

interface SceneState {
  elements: readonly ExcalidrawElementStub[];
  appState: Partial<ExcalidrawAppStateStub>;
  files: Record<string, unknown>;
}

const EMPTY_SCENE: SceneState = {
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
 * Drawing load + autosave — the `useCanvasPersistence` policy (ADR-035) in
 * `useDebouncedDocument`; this hook supplies the drawing-shaped callbacks:
 * the viewMode-conditional payload and the scene-aware load with fallback.
 */
export function useDrawingState({ tab }: UseDrawingStateOptions) {
  const [viewMode, setViewMode] = useState<DrawingViewMode>("canvas");
  const [initialData, setInitialData] =
    useState<Partial<ExcalidrawSceneData> | null>(null);
  const [rawMarkdown, setRawMarkdownState] = useState("");

  const sceneDataRef = useRef<SceneState>(EMPTY_SCENE);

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

  const {
    isLoaded,
    markLoaded,
    saveNow,
    triggerSave,
  } = useDebouncedDocument<DrawingSavePayload>({
    tab,
    debounceMs: 400,
    serialize: () => ({
      dataJson: viewMode === "raw" ? "" : buildSceneJson(),
      rawMarkdown: viewMode === "raw" ? rawMarkdown : null,
    }),
    persist: ({ dataJson, rawMarkdown: raw }) =>
      invoke("save_drawing", {
        path: tab.path,
        dataJson,
        rawMarkdown: raw,
      }),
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
        const payload = await invoke<DrawingPayload>("read_drawing", {
          path: tab.path,
        });
        if (isCancelled) return;

        let scene: Partial<ExcalidrawSceneData>;
        try {
          scene = JSON.parse(payload.data_json);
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
        markLoaded();
      } catch (err) {
        console.error("Failed to load drawing:", err);
        if (isCancelled) return;
        fallback();
        setInitialData(sceneDataRef.current);
        setRawMarkdownState("");
        markLoaded();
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
      const prev = sceneDataRef.current;
      const nextFiles = files || prev.files;
      const elementsDirty = haveElementsChanged(prev.elements, elements);
      const filesDirty = haveFilesChanged(prev.files, nextFiles);
      const gridDirty = prev.appState.gridSize !== appState.gridSize;

      sceneDataRef.current = {
        elements,
        appState,
        files: nextFiles,
      };

      if (elementsDirty || filesDirty || gridDirty) {
        triggerSave();
      }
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
        const generated = await invoke<string>("serialize_drawing", {
          dataJson: buildSceneJson(),
          existingMarkdown: rawMarkdown,
        });
        setRawMarkdownState(generated);
        setViewMode("raw");
      } catch (err) {
        console.error("Failed to serialize drawing markdown:", err);
      }
    } else {
      // Raw → canvas: ask Rust to parse the markdown back into a scene.
      try {
        const parsed = await invoke<DrawingPayload>("parse_drawing", {
          content: rawMarkdown,
        });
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