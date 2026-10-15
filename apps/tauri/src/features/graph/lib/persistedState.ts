// Store/snapshot persistence for the graph leaf (ADR-031 §3 graph split):
// read + debounced write of the filter/local/display controls and the camera
// (zoom + offset) under `graphState:<tab path>` in the workspace store.
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type {
  PersistedGraphState,
  PersistenceValues,
  ViewTransform,
} from "../types";
import type { Ref } from "./interactions";

function buildPersistedState(
  values: PersistenceValues,
  camera: ViewTransform,
): PersistedGraphState {
  return {
    query: values.query,
    local: false,
    localDepth: values.localDepth,
    localRoot: null,
    showOrphans: values.showOrphans,
    showTags: values.showTags,
    showFolders: values.showFolders,
    showAttach: values.showAttach,
    hideUnresolved: values.hideUnresolved,
    showArrows: values.showArrows,
    colorMode: values.colorMode,
    colorGroups: values.colorGroups,
    controlsOpen: values.controlsOpen,
    camera: { scale: camera.scale, ox: camera.ox, oy: camera.oy },
    nodeSizeMult: values.nodeSizeMult,
    lineSizeMult: values.lineSizeMult,
    textFadeMult: values.textFadeMult,
    repelStrength: values.repelStrength,
    linkDistance: values.linkDistance,
    linkStrength: values.linkStrength,
    centerStrength: values.centerStrength,
    localForelinks: values.localForelinks,
    localBacklinks: values.localBacklinks,
    localInterlinks: values.localInterlinks,
  };
}

/** Restore a saved snapshot: applies state + camera, then bridges readiness. */
export function usePersistedGraphState(
  tabPath: string,
  values: PersistenceValues,
  viewRef: Ref<ViewTransform & { fitted: boolean }>,
  onRestore: (saved: PersistedGraphState) => void,
): void {
  const onRestoreRef = useRef(onRestore);
  onRestoreRef.current = onRestore;
  const {
    query,
    local,
    localDepth,
    localRoot,
    showOrphans,
    showTags,
    showFolders,
    showAttach,
    hideUnresolved,
    showArrows,
    colorMode,
    colorGroups,
    localForelinks,
    localBacklinks,
    localInterlinks,
    nodeSizeMult,
    lineSizeMult,
    textFadeMult,
    repelStrength,
    linkDistance,
    linkStrength,
    centerStrength,
    controlsOpen,
  } = values;
  const [stateReady, setStateReady] = useState(false);

  // Read the stored snapshot once per tab path, then surface the controls.
  useEffect(() => {
    let cancelled = false;
    void invoke<Record<string, unknown>>("get_workspace")
      .then((workspace) => {
        if (cancelled) return;
        const saved = workspace[`graphState:${tabPath}`] as
          | PersistedGraphState
          | undefined;
        if (saved) onRestoreRef.current(saved);
        setStateReady(true);
      })
      .catch(() => setStateReady(true));
    return () => {
      cancelled = true;
    };
  }, [tabPath]);

  // Debounced snapshot write whenever a control or the camera changes.
  useEffect(() => {
    if (!stateReady) return;
    const state = buildPersistedState(
      {
        query,
        local,
        localDepth,
        localRoot,
        showOrphans,
        showTags,
        showFolders,
        showAttach,
        hideUnresolved,
        showArrows,
        colorMode,
        controlsOpen,
        colorGroups,
        localForelinks,
        localBacklinks,
        localInterlinks,
        nodeSizeMult,
        lineSizeMult,
        textFadeMult,
        repelStrength,
        linkDistance,
        linkStrength,
        centerStrength,
      },
      viewRef.current,
    );
    const timer = window.setTimeout(() => {
      void invoke("set_workspace_key", {
        key: `graphState:${tabPath}`,
        value: state,
      });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [
    stateReady,
    tabPath,
    query,
    local,
    localDepth,
    localRoot,
    showOrphans,
    showTags,
    showFolders,
    showAttach,
    hideUnresolved,
    showArrows,
    colorMode,
    controlsOpen,
    colorGroups,
    localForelinks,
    localBacklinks,
    localInterlinks,
    nodeSizeMult,
    lineSizeMult,
    textFadeMult,
    repelStrength,
    linkDistance,
    linkStrength,
    centerStrength,
    viewRef,
  ]);
}
