import { useCallback, useMemo, useRef, useState } from "react";
import {
  stableDocumentFingerprint,
  type DocumentAuthority,
  type LeafAdapter,
  type ViewTabInfo,
} from "@workspace/app-api";
import { expectSuccess } from "@workspace/platform";
import {
  currentDrawingMountScope,
  markDrawingReadyStage,
} from "../lib/benchHook";
import type { DrawingViewContextValue } from "../lib/drawingViewContext";
import { useDrawingDocumentLease } from "./useDrawingDocumentLease";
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
  viewContext?: DrawingViewContextValue | null;
}

const EMPTY_SCENE: SceneSnapshot = Object.freeze({
  elements: [],
  appState: {},
  files: {},
});

const SAVE_DEBOUNCE_MS = 400;

function authorityOf(viewContext?: DrawingViewContextValue | null): DocumentAuthority {
  const authority = viewContext?.documentAuthority;
  if (!authority) {
    throw new Error("Drawing vendor view requires an injected DocumentAuthority");
  }
  return authority;
}

/** Endpoint tables resolved lazily: callbacks run long after render. */
function queriesOf(viewContext?: DrawingViewContextValue | null) {
  const queries = viewContext?.endpoints?.queries;
  if (!queries) {
    throw new Error("Drawing vendor view requires injected endpoint tables");
  }
  return queries;
}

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
 * Drawing load + autosave as a canonical-authority lease: the adapter owns
 * the viewMode-conditional payload, the scene-aware load/apply and the
 * revision-checked save; the authority owns baseline, conflict, debounce and
 * the single external subscription (ADR-0140/44).
 */
export function useDrawingState({ tab, viewContext }: UseDrawingStateOptions) {
  const [viewMode, setViewMode] = useState<DrawingViewMode>("canvas");
  const [initialData, setInitialData] =
    useState<Partial<ExcalidrawSceneData> | null>(null);
  const [rawMarkdown, setRawMarkdownState] = useState("");
  const [sceneEpoch, setSceneEpoch] = useState(0);

  const viewContextRef = useRef(viewContext);
  viewContextRef.current = viewContext;
  const authority = authorityOf(viewContext);
  const onFileChanged = viewContext?.onFileChanged;

  const viewModeRef = useRef(viewMode);
  viewModeRef.current = viewMode;
  const rawMarkdownRef = useRef(rawMarkdown);
  rawMarkdownRef.current = rawMarkdown;
  const appliedOnceRef = useRef(false);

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

  /** Apply a mode-shaped payload to the live scene state. */
  const applyPayload = useCallback((payload: DrawingSavePayload): boolean => {
    let scene: Partial<ExcalidrawSceneData>;
    try {
      scene = payload.dataJson
        ? (JSON.parse(payload.dataJson) as Partial<ExcalidrawSceneData>)
        : (JSON.parse(makeEmptySceneJson()) as Partial<ExcalidrawSceneData>);
    } catch {
      scene = EMPTY_SCENE;
    }
    sceneDataRef.current = {
      elements: (scene.elements || []).filter((e) => !e.isDeleted),
      appState: { ...scene.appState, viewBackgroundColor: CANVAS_BG },
      files: scene.files || {},
    };
    setInitialData(sceneDataRef.current);
    setRawMarkdownState(payload.rawMarkdown ?? "");
    if (appliedOnceRef.current) {
      // Excalidraw reads `initialData` on mount; a fresh mount applies the
      // reloaded scene to the live surface.
      setSceneEpoch((epoch) => epoch + 1);
    }
    appliedOnceRef.current = true;
    markDrawingReadyStage("ipcRead", currentDrawingMountScope());
    return true;
  }, []);

  const adapter = useMemo<LeafAdapter<DrawingSavePayload>>(
    () => ({
      serialize: () => ({
        dataJson: viewModeRef.current === "raw" ? "" : buildSceneJson(),
        rawMarkdown:
          viewModeRef.current === "raw" ? rawMarkdownRef.current : null,
      }),
      load: async () => {
        const { payload, rev } = await queriesOf(viewContextRef.current)
          .read_drawing_with_rev({ path: tab.path })
          .then(expectSuccess);
        return {
          doc:
            viewModeRef.current === "raw"
              ? { dataJson: "", rawMarkdown: payload.raw_markdown }
              : { dataJson: payload.data_json, rawMarkdown: null },
          rev,
        };
      },
      persist: (doc, cas) =>
        queriesOf(viewContextRef.current)
          .save_drawing({
            path: tab.path,
            data_json: doc.dataJson,
            raw_markdown: doc.rawMarkdown,
            expected_rev: cas.expected,
            force: cas.force,
          })
          .then(expectSuccess),
      fingerprint: fingerprintDrawingPayload,
      apply: (doc) => applyPayload(doc),
    }),
    [applyPayload, buildSceneJson, tab.path],
  );

  const {
    isLoaded,
    hasConflict,
    mutated,
    flush,
    resolveKeepMine,
    resolveReload,
  } = useDrawingDocumentLease<DrawingSavePayload>({
    tab,
    authority,
    onFileChanged,
    debounceMs: SAVE_DEBOUNCE_MS,
    adapter,
  });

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
      if (dirty) mutated();
    },
    [mutated],
  );

  /** Handle raw markdown edits. */
  const setRawMarkdown = useCallback(
    (newMarkdown: string) => {
      rawMarkdownRef.current = newMarkdown;
      setRawMarkdownState(newMarkdown);
      mutated();
    },
    [mutated],
  );

  /**
   * Toggle between canvas and raw-markdown mode. No baseline reseed: the
   * shared revision still describes disk, and the fingerprint domain only
   * changes which echo compare runs until the next save.
   */
  const toggleViewMode = useCallback(async () => {
    if (viewMode === "canvas") {
      try {
        const generated = await queriesOf(viewContextRef.current)
          .serialize_drawing({
            data_json: buildSceneJson(),
            existing_markdown: rawMarkdownRef.current,
          })
          .then(expectSuccess);
        rawMarkdownRef.current = generated;
        setRawMarkdownState(generated);
        setViewMode("raw");
      } catch (err) {
        console.error("Failed to serialize drawing markdown:", err);
      }
    } else {
      try {
        const parsed = await queriesOf(viewContextRef.current)
          .parse_drawing({ content: rawMarkdownRef.current })
          .then(expectSuccess);
        const scene = JSON.parse(
          parsed.data_json,
        ) as Partial<ExcalidrawSceneData>;
        sceneDataRef.current = {
          elements: (scene.elements || []).filter((e) => !e.isDeleted),
          appState: scene.appState || {},
          files: scene.files || {},
        };
        setInitialData(sceneDataRef.current);
        setViewMode("canvas");
      } catch (err) {
        console.error("Failed to parse drawing data from raw markdown:", err);
      }
    }
  }, [viewMode, buildSceneJson]);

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
    saveNow: flush,
    toggleViewMode,
    resolveConflictKeepMine: resolveKeepMine,
    resolveConflictReload: resolveReload,
  };
}
