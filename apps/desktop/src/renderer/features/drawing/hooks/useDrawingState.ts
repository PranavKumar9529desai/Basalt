import { useCallback, useEffect, useRef, useState } from "react";
import { expectSuccess } from "@workspace/platform";
import {
  currentDrawingMountScope,
  markDrawingReadyStage,
  runDrawingSpan,
} from "../lib/benchHook";
import {
  stableDocumentFingerprint,
  useDebouncedDocument,
  type ViewTabInfo,
  getViewEndpoints,
} from "@workspace/views";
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
 * Fingerprint domain for the revision check. Canvas-mode payloads carry
 * the scene JSON; raw-mode payloads carry the markdown text. Scene
 * fingerprints cover the elements that persist (deleted stubs filtered),
 * the grid size, and the binary files, independent of view-state fields
 * the save path rebuilds on every write.
 */
export function fingerprintDrawingPayload(payload: DrawingSavePayload): string {
  if (!payload.dataJson) return `raw:${payload.rawMarkdown ?? ""}`;
  try {
    const scene = JSON.parse(payload.dataJson) as Partial<ExcalidrawSceneData>;
    return stableDocumentFingerprint({
      elements: (scene.elements ?? []).filter((e) => !e.isDeleted),
      gridSize: scene.appState?.gridSize ?? null,
      files: scene.files ?? {},
    });
  } catch {
    return `json:${payload.dataJson}`;
  }
}

/**
 * Drawing load + autosave — the `useCanvasPersistence` policy (ADR-028) in
 * `useDebouncedDocument`; this hook supplies the drawing-shaped callbacks:
 * the viewMode-conditional payload and the scene-aware load with fallback.
 * External edits reload a clean leaf (remounting the Excalidraw surface via
 * `sceneEpoch`), surface a conflict on a dirty leaf, and revision-check
 * overwrite saves (ADR-0140/44).
 */
export function useDrawingState({ tab }: UseDrawingStateOptions) {
  const [viewMode, setViewMode] = useState<DrawingViewMode>("canvas");
  const [initialData, setInitialData] =
    useState<Partial<ExcalidrawSceneData> | null>(null);
  const [rawMarkdown, setRawMarkdownState] = useState("");
  const [sceneEpoch, setSceneEpoch] = useState(0);

  const viewModeRef = useRef(viewMode);
  viewModeRef.current = viewMode;
  const loadDrawingRef = useRef<(() => Promise<void>) | null>(null);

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

  /** Disk payload shaped the way the given mode serializes, for the
   *  kernel's revision check and its own-save echo suppression. */
  const readDiskPayload = useCallback(
    async (mode: DrawingViewMode): Promise<DrawingSavePayload> => {
      const payload = await getViewEndpoints().queries
        .read_drawing({ path: tab.path })
        .then(expectSuccess);
      return mode === "raw"
        ? { dataJson: "", rawMarkdown: payload.raw_markdown }
        : { dataJson: payload.data_json, rawMarkdown: null };
    },
    [tab.path],
  );

  const {
    isLoaded,
    hasConflict,
    markLoaded,
    saveNow,
    triggerSave,
    syncBaseline,
    resolveConflictKeepMine,
    resolveConflictReload,
  } = useDebouncedDocument<DrawingSavePayload>({
    tab,
    debounceMs: 400,
    serialize: () => ({
      dataJson: viewMode === "raw" ? "" : buildSceneJson(),
      rawMarkdown: viewMode === "raw" ? rawMarkdown : null,
    }),
    persist: ({ dataJson, rawMarkdown: raw }, cas) =>
      getViewEndpoints().queries
        .save_drawing({
          path: tab.path,
          data_json: dataJson,
          raw_markdown: raw,
          expected_rev: cas.expectedRev,
          force: cas.force,
        })
        .then(expectSuccess),
    fingerprint: fingerprintDrawingPayload,
    readDisk: () => readDiskPayload(viewModeRef.current),
    onExternalReload: () => loadDrawingRef.current?.(),
  });

  /** Read the drawing from disk and apply it to scene/state. Returns the
   *  mode-shaped payload for the revision baseline plus the disk revision
   *  the save CAS compares against. */
  const loadDrawing = useCallback(
    async (
      mode: DrawingViewMode,
    ): Promise<{ shaped: DrawingSavePayload; rev: string }> => {
      const { payload, rev } = await getViewEndpoints().queries
        .read_drawing_with_rev({
          path: tab.path,
        })
        .then(expectSuccess);

      let scene: Partial<ExcalidrawSceneData>;
      try {
        scene = runDrawingSpan("JSON.parse", () =>
          JSON.parse(payload.data_json),
        );
      } catch {
        try {
          scene = JSON.parse(makeEmptySceneJson());
        } catch {
          scene = EMPTY_SCENE;
        }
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
      return {
        shaped:
          mode === "raw"
            ? { dataJson: "", rawMarkdown: payload.raw_markdown }
            : { dataJson: payload.data_json, rawMarkdown: null },
        rev,
      };
    },
    [tab.path],
  );

  loadDrawingRef.current = async () => {
    const { shaped, rev } = await loadDrawing(viewModeRef.current);
    markLoaded(tab.path, shaped, rev);
    // Excalidraw reads `initialData` on mount; a fresh mount applies the
    // reloaded scene to the live surface.
    setSceneEpoch((epoch) => epoch + 1);
  };

  /** Load drawing on mount or path change. */
  useEffect(() => {
    let isCancelled = false;

    void (async () => {
      try {
        const { shaped, rev } = await loadDrawing(viewModeRef.current);
        if (isCancelled) return;
        markLoaded(tab.path, shaped, rev);
        markDrawingReadyStage("ipcRead", currentDrawingMountScope());
      } catch (err) {
        console.error("Failed to load drawing:", err);
        if (isCancelled) return;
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
        setInitialData(sceneDataRef.current);
        setRawMarkdownState("");
        markLoaded(tab.path, { dataJson: makeEmptySceneJson(), rawMarkdown: null });
        markDrawingReadyStage("ipcRead", currentDrawingMountScope());
      }
    })();

    return () => {
      isCancelled = true;
    };
  }, [tab.path, markLoaded, loadDrawing]);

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

  /** Toggle between Canvas mode and Raw Markdown mode. The fingerprint
   *  domain differs per mode, so the revision baseline re-seeds from a
   *  fresh disk read in the incoming mode's shape. */
  const toggleViewMode = useCallback(async () => {
    if (viewMode === "canvas") {
      // Canvas → raw: ask Rust to serialize the scene into the hybrid format.
      try {
        const generated = await getViewEndpoints().queries
          .serialize_drawing({
            data_json: buildSceneJson(),
            existing_markdown: rawMarkdown,
          })
          .then(expectSuccess);
        setRawMarkdownState(generated);
        setViewMode("raw");
        try {
          syncBaseline(await readDiskPayload("raw"));
        } catch {
          // Baseline stays in the old mode's domain; the next save's
          // revision check surfaces a mismatch as a conflict.
        }
      } catch (err) {
        console.error("Failed to serialize drawing markdown:", err);
      }
    } else {
      // Raw → canvas: ask Rust to parse the markdown back into a scene.
      try {
        const parsed = await getViewEndpoints().queries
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
        try {
          syncBaseline(await readDiskPayload("canvas"));
        } catch {
          // Same fallback as the canvas → raw direction.
        }
      } catch (err) {
        console.error("Failed to parse drawing data from raw markdown:", err);
      }
    }
  }, [viewMode, rawMarkdown, buildSceneJson, readDiskPayload, syncBaseline]);

  return {
    isLoaded,
    hasConflict,
    sceneEpoch,
    viewMode,
    initialData,
    rawMarkdown,
    sceneDataRef,
    onSceneChange,
    setRawMarkdown,
    saveNow,
    toggleViewMode,
    resolveConflictKeepMine,
    resolveConflictReload,
  };
}
