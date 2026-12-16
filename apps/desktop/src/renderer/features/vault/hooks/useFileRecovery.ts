import { useCallback, useState } from "react";
import { expectSuccess } from "@workspace/platform";
import { getViewEndpoints } from "@workspace/views";
import { useRecoveryFiles } from "./useRecoveryFiles";
import { useRecoveryPreview } from "./useRecoveryPreview";
import { useRecoveryTimeline } from "./useRecoveryTimeline";
import { errorMessage } from "../lib/recovery";

/**
 * File recovery dialog state: the vault file search, the selected note's
 * timeline, and the selected version's content.
 */
export function useFileRecovery(open: boolean, initialPath?: string | null) {
  const files = useRecoveryFiles(open, initialPath);
  const timeline = useRecoveryTimeline(open, files.selectedPath);
  const previewState = useRecoveryPreview(
    open,
    files.selectedPath,
    timeline.selectedTimestamp,
    timeline.previousVersion,
  );

  const { selectedPath, selectPath } = files;
  const {
    selectedTimestamp,
    selectVersion: selectTimelineVersion,
    reload,
  } = timeline;

  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  const setSelectedPath = useCallback(
    (path: string) => {
      setRestoreError(null);
      selectPath(path);
    },
    [selectPath],
  );

  const selectVersion = useCallback(
    (timestamp: string) => {
      setRestoreError(null);
      selectTimelineVersion(timestamp);
    },
    [selectTimelineVersion],
  );

  const restoreSelected = useCallback(async (): Promise<boolean> => {
    if (!selectedPath || !selectedTimestamp) return false;
    setIsRestoring(true);
    setRestoreError(null);
    try {
      await getViewEndpoints().queries
        .restore_recovery_version({
          path: selectedPath,
          timestamp: selectedTimestamp,
        })
        .then(expectSuccess);
      reload();
      return true;
    } catch (caught) {
      setRestoreError(errorMessage(caught));
      return false;
    } finally {
      setIsRestoring(false);
    }
  }, [selectedPath, selectedTimestamp, reload]);

  return {
    files: files.files,
    filesStatus: files.status,
    filesError: files.error,
    query: files.query,
    setQuery: files.setQuery,
    selectedPath,
    setSelectedPath,
    retryFiles: files.retry,
    versions: timeline.versions,
    versionsStatus: timeline.status,
    selectedVersion: timeline.selectedVersion,
    selectedTimestamp,
    selectVersion,
    previousVersion: timeline.previousVersion,
    preview: previewState.preview,
    reloadPreview: previewState.reloadPreview,
    showDiff: previewState.showDiff,
    setShowDiff: previewState.setShowDiff,
    diff: previewState.diff,
    isRestoring,
    restoreError,
    restoreSelected,
  };
}
