// Store/snapshot persistence for the graph leaf (ADR-031 §3 graph split).
import { useEffect, useRef, useState } from "react";
import type {
  PersistableCamera,
  PersistedGraphState,
  PersistenceValues,
  ViewTransform,
} from "../types";
import { isDefaultCamera } from "./geometry";
import type { Ref } from "./interactions";

export function buildPersistedState(
  values: PersistenceValues,
  camera: PersistableCamera,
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
    camera:
      camera.fitted && !isDefaultCamera(camera)
        ? { scale: camera.scale, ox: camera.ox, oy: camera.oy }
        : undefined,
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
  onSave: (tabPath: string, state: unknown | null) => void,
  onRead: (tabPath: string) => unknown,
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
  const skipNextSaveRef = useRef(true);

  // Read the stored snapshot once per tab path, then surface the controls.
  useEffect(() => {
    skipNextSaveRef.current = true;
    setStateReady(false);
    const saved = onRead(tabPath);
    if (saved && typeof saved === "object") {
      const state = saved as PersistedGraphState;
      if (state.camera && isDefaultCamera(state.camera)) {
        state.camera = undefined;
      }
      onRestoreRef.current(state);
    }
    setStateReady(true);
  }, [tabPath, onRead]);

  // Debounced snapshot write whenever a control or the camera changes.
  useEffect(() => {
    if (!stateReady) return;
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }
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
    onSave(tabPath, state);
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
    onSave,
  ]);
}
