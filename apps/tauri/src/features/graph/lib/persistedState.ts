// Store/snapshot persistence for the graph leaf (ADR-031 §3 graph split).
import { useEffect, useRef, useState } from "react";
import { RunOnceScheduler } from "@workspace/utils";
import { useGraphControlsStore } from "../store";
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
  _values: PersistenceValues,
  viewRef: Ref<ViewTransform & { fitted: boolean }>,
  onRestore: (saved: PersistedGraphState) => void,
  onSave: (tabPath: string, state: unknown | null) => void,
  onRead: (tabPath: string) => unknown,
): void {
  const onRestoreRef = useRef(onRestore);
  onRestoreRef.current = onRestore;
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;
  const onReadRef = useRef(onRead);
  onReadRef.current = onRead;

  const [stateReady, setStateReady] = useState(false);
  const skipNextSaveRef = useRef(true);

  // Read the stored snapshot strictly once per tab path (NOT on services re-renders).
  useEffect(() => {
    skipNextSaveRef.current = true;
    setStateReady(false);
    const saved = onReadRef.current(tabPath);
    if (saved && typeof saved === "object") {
      const state = saved as PersistedGraphState;
      if (state.camera && isDefaultCamera(state.camera)) {
        state.camera = undefined;
      }
      onRestoreRef.current(state);
    }
    setStateReady(true);
  }, [tabPath]);

  // Debounced snapshot write: subscribe directly to useGraphControlsStore
  // so any query edit, tag toggle, or slider adjustment saves reliably.
  useEffect(() => {
    if (!stateReady) return;
    const save = onSaveRef.current;
    const scheduler = new RunOnceScheduler(() => {
      const currentControls = useGraphControlsStore.getState();
      const state = buildPersistedState(currentControls, viewRef.current);
      save(tabPath, state);
    }, 200);

    const unsubscribe = useGraphControlsStore.subscribe(() => {
      if (skipNextSaveRef.current) {
        skipNextSaveRef.current = false;
        return;
      }
      scheduler.schedule();
    });

    return () => {
      unsubscribe();
      scheduler.cancel();
      // Flush final state on tab switch / unmount
      const currentControls = useGraphControlsStore.getState();
      // eslint-disable-next-line react-hooks/exhaustive-deps -- viewRef is a stable engine ref
      const state = buildPersistedState(currentControls, viewRef.current);
      save(tabPath, state);
    };
  }, [stateReady, tabPath, viewRef]);
}
