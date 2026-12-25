import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import {
  createFileRecoveryController,
  type FileRecoveryController,
} from "./useFileRecoveryController.native";
import { olderVersion } from "../lib/recovery";

/**
 * File recovery dialog state: thin React subscription over the native
 * `FileRecoveryController` (wrapper cleanup deferred to #647).
 */
export function useFileRecovery(open: boolean, initialPath?: string | null) {
  const controllerRef = useRef<FileRecoveryController | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = createFileRecoveryController();
  }
  const controller = controllerRef.current;

  useEffect(() => {
    controller.setOpen(open, initialPath);
  }, [controller, open, initialPath]);

  useEffect(() => {
    return () => {
      controller.destroy();
    };
  }, [controller]);

  const subscribe = useCallback(
    (onStoreChange: () => void) => controller.subscribe(onStoreChange),
    [controller],
  );
  const getSnapshot = useCallback(() => controller.getState(), [controller]);
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  const selectedVersion =
    state.versions.find(
      (version) => version.timestamp === state.selectedTimestamp,
    ) ?? null;
  const previousVersion = olderVersion(state.versions, state.selectedTimestamp);

  return {
    files: state.files,
    filesStatus: state.filesStatus,
    filesError: state.filesError,
    query: state.query,
    setQuery: controller.setQuery,
    selectedPath: state.selectedPath,
    setSelectedPath: controller.setSelectedPath,
    retryFiles: controller.retryFiles,
    versions: state.versions,
    versionsStatus: state.versionsStatus,
    selectedVersion,
    selectedTimestamp: state.selectedTimestamp,
    selectVersion: controller.selectVersion,
    previousVersion,
    preview: state.preview,
    reloadPreview: controller.reloadPreview,
    showDiff: state.showDiff,
    setShowDiff: controller.setShowDiff,
    diff: state.diff,
    isRestoring: state.isRestoring,
    restoreError: state.restoreError,
    restoreSelected: controller.restoreSelected,
  };
}
