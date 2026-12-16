import { useCallback, useEffect, useState } from "react";
import { expectSuccess } from "@workspace/platform";
import { getViewEndpoints } from "@workspace/views";
import { errorMessage } from "../lib/recovery";
import type {
  RecoveryDiff,
  RecoveryDiffState,
  RecoveryPreview,
  RecoveryVersion,
} from "../types";

export interface RecoveryPreviewState {
  preview: RecoveryPreview;
  reloadPreview: () => void;
  showDiff: boolean;
  setShowDiff: (value: boolean) => void;
  diff: RecoveryDiffState;
}

/**
 * The selected version's content, plus its diff against the next older
 * version when the user asks for changes. `null` from the backend is a
 * missing row, not a load in progress; the union keeps those states distinct.
 */
export function useRecoveryPreview(
  open: boolean,
  selectedPath: string,
  selectedTimestamp: string | null,
  previousVersion: RecoveryVersion | null,
): RecoveryPreviewState {
  const [preview, setPreview] = useState<RecoveryPreview>({ status: "idle" });
  const [previewNonce, setPreviewNonce] = useState(0);
  const [showDiff, setShowDiff] = useState(false);
  const [diff, setDiff] = useState<RecoveryDiffState>({ status: "idle" });

  useEffect(() => {
    if (!open) {
      setPreview({ status: "idle" });
      setDiff({ status: "idle" });
      setShowDiff(false);
      return;
    }
    if (!selectedPath || !selectedTimestamp) {
      setPreview({ status: "idle" });
      return;
    }
    let cancelled = false;
    setPreview({ status: "loading" });
    void getViewEndpoints().queries
      .get_recovery_version({
        path: selectedPath,
        timestamp: selectedTimestamp,
      })
      .then(expectSuccess)
      .then((content) => {
        if (cancelled) return;
        if (content === null) setPreview({ status: "missing" });
        else if (content === "") setPreview({ status: "empty" });
        else setPreview({ status: "ready", content });
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setPreview({ status: "error", message: errorMessage(caught) });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, selectedPath, selectedTimestamp, previewNonce]);

  // Diff: the selected version against the next older one; the oldest has no
  // older row, so it diffs against an empty file instead of refusing.
  useEffect(() => {
    if (!open || !showDiff || !selectedPath || !selectedTimestamp) {
      setDiff({ status: "idle" });
      return;
    }
    let cancelled = false;
    setDiff({ status: "loading" });
    void getViewEndpoints().queries
      .diff_recovery_versions({
        path: selectedPath,
        older_timestamp: previousVersion?.timestamp ?? null,
        newer_timestamp: selectedTimestamp,
      })
      .then(expectSuccess)
      .then((result) => {
        if (!cancelled)
          setDiff({ status: "ready", diff: result as unknown as RecoveryDiff });
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setDiff({ status: "error", message: errorMessage(caught) });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, showDiff, selectedPath, selectedTimestamp, previousVersion]);

  const reloadPreview = useCallback(() => {
    setPreviewNonce((current) => current + 1);
  }, []);

  return { preview, reloadPreview, showDiff, setShowDiff, diff };
}
