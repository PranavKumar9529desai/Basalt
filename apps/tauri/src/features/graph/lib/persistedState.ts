// Store/snapshot persistence for the graph leaf (ADR-031 §3 graph split).
import { useEffect, useRef, useState } from "react";
import type {
  PersistedGraphState,
  PersistenceValues,
  ViewTransform,
} from "../types";
import type { Ref } from "./interactions";

export function isDefaultCamera(camera: ViewTransform): boolean {
  return camera.scale === 1 && camera.ox === 0 && camera.oy === 0;
}

export interface PersistableCamera extends ViewTransform {
  fitted?: boolean;
}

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

  // Read the stored snapshot once per tab path, then surface the controls.
  useEffect(() => {
    const saved = onRead(tabPath);
    if (saved && typeof saved === "object") {
      onRestoreRef.current(saved as PersistedGraphState);
    }
    setStateReady(true);
  }, [tabPath, onRead]);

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
