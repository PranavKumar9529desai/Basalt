import { useCallback, useState } from "react";
import { invoke } from "@workspace/platform";
import { useRecoveryFileList } from "./useRecoveryFileList";
import { useRecoveryPreview } from "./useRecoveryPreview";
import { useRecoveryTimeline } from "./useRecoveryTimeline";
import { errorMessage } from "../lib/recovery";

/**
 * File recovery dialog state: the file list, the selected note's timeline,
 * and the selected version's content. Restore messages live here because they
 * describe the dialog, not any single pane.
 */
export function useFileRecovery(open: boolean, initialPath?: string | null) {
  const list = useRecoveryFileList(open, initialPath);
  const timeline = useRecoveryTimeline(open, list.selectedPath);
  const previewState = useRecoveryPreview(
    open,
    list.selectedPath,
    timeline.selectedTimestamp,
    timeline.previousVersion,
  );

  const { selectedPath, setSelectedPath: selectPath } = list;
  const {
    selectedTimestamp,
    selectVersion: selectTimelineVersion,
    reload: reloadTimeline,
  } = timeline;

  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [restoredAt, setRestoredAt] = useState<number | null>(null);

  const clearRestoreMessage = useCallback(() => {
    setRestoreError(null);
    setRestoredAt(null);
  }, []);

  const setSelectedPath = useCallback(
    (path: string) => {
      clearRestoreMessage();
      selectPath(path);
    },
    [clearRestoreMessage, selectPath],
  );

  const selectVersion = useCallback(
    (timestamp: string) => {
      clearRestoreMessage();
      selectTimelineVersion(timestamp);
    },
    [clearRestoreMessage, selectTimelineVersion],
  );

  const restoreSelected = useCallback(async (): Promise<boolean> => {
    if (!selectedPath || !selectedTimestamp) return false;
    setIsRestoring(true);
    setRestoreError(null);
    try {
      await invoke("restore_recovery_version", {
        path: selectedPath,
        timestamp: selectedTimestamp,
      });
      setRestoredAt(Date.now());
      reloadTimeline();
      return true;
    } catch (caught) {
      setRestoreError(errorMessage(caught));
      return false;
    } finally {
      setIsRestoring(false);
    }
  }, [selectedPath, selectedTimestamp, reloadTimeline]);

  return {
    files: list.files,
    filesStatus: list.status,
    filesError: list.error,
    filteredFiles: list.filteredFiles,
    searchQuery: list.searchQuery,
    setSearchQuery: list.setSearchQuery,
    selectedPath: list.selectedPath,
    setSelectedPath,
    retryFiles: list.retry,
    versions: timeline.versions,
    versionsStatus: timeline.status,
    versionsError: timeline.error,
    selectedVersion: timeline.selectedVersion,
    selectedTimestamp: timeline.selectedTimestamp,
    selectVersion,
    previousVersion: timeline.previousVersion,
    hasOlderVersion: timeline.previousVersion !== null,
    retryVersions: timeline.retry,
    preview: previewState.preview,
    reloadPreview: previewState.reloadPreview,
    showDiff: previewState.showDiff,
    setShowDiff: previewState.setShowDiff,
    diff: previewState.diff,
    isRestoring,
    restoreError,
    restoredAt,
    restoreSelected,
  };
}
