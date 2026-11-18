import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@workspace/platform";
import type { RecoveryDiff, RecoveryVersion } from "../types";

export type RecoveryPreview =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; content: string }
  | { status: "empty" }
  | { status: "missing" }
  | { status: "error"; message: string };

export type RecoveryDiffState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; diff: RecoveryDiff }
  | { status: "error"; message: string };

export type RecoveryListStatus = "idle" | "loading" | "ready" | "error";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The note at the end of the timeline has nothing older to diff against. */
function olderVersion(
  versions: RecoveryVersion[],
  timestamp: string | null,
): RecoveryVersion | null {
  if (!timestamp) return null;
  const index = versions.findIndex((version) => version.timestamp === timestamp);
  return index >= 0 ? (versions[index + 1] ?? null) : null;
}

export function useFileRecovery(open: boolean, initialPath?: string | null) {
  const [files, setFiles] = useState<string[]>([]);
  const [filesStatus, setFilesStatus] = useState<RecoveryListStatus>("idle");
  const [filesError, setFilesError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedPath, setSelectedPath] = useState("");

  const [versions, setVersions] = useState<RecoveryVersion[]>([]);
  const [versionsStatus, setVersionsStatus] =
    useState<RecoveryListStatus>("idle");
  const [versionsError, setVersionsError] = useState<string | null>(null);
  const [selectedTimestamp, setSelectedTimestamp] = useState<string | null>(
    null,
  );

  const [preview, setPreview] = useState<RecoveryPreview>({ status: "idle" });
  const [previewNonce, setPreviewNonce] = useState(0);
  const [showDiff, setShowDiff] = useState(false);
  const [diff, setDiff] = useState<RecoveryDiffState>({ status: "idle" });

  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [restoredAt, setRestoredAt] = useState<number | null>(null);

  const [listsNonce, setListsNonce] = useState(0);
  const initialPathRef = useRef(initialPath);
  initialPathRef.current = initialPath;
  const selectedPathRef = useRef("");
  selectedPathRef.current = selectedPath;

  const selectedVersion = useMemo(
    () =>
      versions.find((version) => version.timestamp === selectedTimestamp) ??
      null,
    [versions, selectedTimestamp],
  );
  const previousVersion = useMemo(
    () => olderVersion(versions, selectedTimestamp),
    [versions, selectedTimestamp],
  );

  const filteredFiles = useMemo(() => {
    if (!searchQuery) return files;
    const query = searchQuery.toLowerCase();
    return files.filter((path) => path.toLowerCase().includes(query));
  }, [files, searchQuery]);

  // Open: flush notes waiting on the throttle window, reclaim expired versions,
  // then list the files that have history.
  useEffect(() => {
    if (!open) {
      setFiles([]);
      setFilesStatus("idle");
      setFilesError(null);
      setSelectedPath("");
      setSearchQuery("");
      setVersions([]);
      setSelectedTimestamp(null);
      setPreview({ status: "idle" });
      setDiff({ status: "idle" });
      setShowDiff(false);
      setRestoreError(null);
      setRestoredAt(null);
      return;
    }
    let cancelled = false;
    setFilesStatus("loading");
    setFilesError(null);
    void (async () => {
      const maintenance = await Promise.allSettled([
        invoke("flush_recovery_snapshots"),
        invoke("purge_expired_versions"),
      ]);
      maintenance.forEach((outcome, index) => {
        if (outcome.status === "rejected") {
          console.error(
            `[useFileRecovery] ${index === 0 ? "flush" : "purge"} failed:`,
            outcome.reason,
          );
        }
      });
      const paths = await invoke<string[]>("list_recovery_files");
      if (cancelled) return;
      setFiles(paths);
      setFilesStatus("ready");
      // Obsidian-strict: the timeline stays empty until a file is picked,
      // except when the dialog was opened for a specific note.
      const wanted = initialPathRef.current;
      if (wanted && paths.includes(wanted)) {
        setSelectedPath(wanted);
      } else if (selectedPathRef.current && !paths.includes(selectedPathRef.current)) {
        setSelectedPath("");
      }
    })().catch((error: unknown) => {
      if (cancelled) return;
      setFilesStatus("error");
      setFilesError(errorMessage(error));
    });
    return () => {
      cancelled = true;
    };
  }, [open, listsNonce]);

  const versionsEpoch = useRef(0);
  const loadVersions = useCallback(
    async (path: string): Promise<RecoveryVersion[]> => {
      const epoch = ++versionsEpoch.current;
      const list = await invoke<RecoveryVersion[]>("list_recovery_versions", {
        path,
      });
      // A slower request for a previously selected file loses to the file the
      // user has since chosen.
      if (epoch !== versionsEpoch.current) return list;
      setVersions(list);
      setSelectedTimestamp(list[0]?.timestamp ?? null);
      return list;
    },
    [],
  );

  // Path selected: load its timeline and select the newest version.
  useEffect(() => {
    if (!open || !selectedPath) {
      setVersions([]);
      setVersionsStatus(selectedPath ? "loading" : "idle");
      setSelectedTimestamp(null);
      setPreview({ status: "idle" });
      return;
    }
    let cancelled = false;
    setVersionsStatus("loading");
    setVersionsError(null);
    setRestoreError(null);
    setRestoredAt(null);
    setVersions([]);
    setSelectedTimestamp(null);
    setPreview({ status: "loading" });
    void loadVersions(selectedPath)
      .then(() => {
        if (!cancelled) setVersionsStatus("ready");
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setVersionsStatus("error");
        setVersionsError(errorMessage(error));
        setPreview({ status: "idle" });
      });
    return () => {
      cancelled = true;
    };
  }, [open, selectedPath, loadVersions, listsNonce]);

  // Selected version: fetch its content. `null` is a missing row, not a load in
  // progress; the union keeps those states distinct.
  useEffect(() => {
    if (!open || !selectedPath || !selectedTimestamp) {
      setPreview({ status: "idle" });
      return;
    }
    let cancelled = false;
    setPreview({ status: "loading" });
    void invoke<string | null>("get_recovery_version", {
      path: selectedPath,
      timestamp: selectedTimestamp,
    })
      .then((content) => {
        if (cancelled) return;
        if (content === null) setPreview({ status: "missing" });
        else if (content === "") setPreview({ status: "empty" });
        else setPreview({ status: "ready", content });
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setPreview({ status: "error", message: errorMessage(error) });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, selectedPath, selectedTimestamp, previewNonce]);

  // Diff: the selected version against the next older one, matching the
  // Obsidian timeline semantics.
  useEffect(() => {
    if (
      !open ||
      !showDiff ||
      !selectedPath ||
      !selectedTimestamp ||
      !previousVersion
    ) {
      setDiff({ status: "idle" });
      return;
    }
    let cancelled = false;
    setDiff({ status: "loading" });
    void invoke<RecoveryDiff>("diff_recovery_versions", {
      path: selectedPath,
      olderTimestamp: previousVersion.timestamp,
      newerTimestamp: selectedTimestamp,
    })
      .then((result) => {
        if (!cancelled) setDiff({ status: "ready", diff: result });
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setDiff({ status: "error", message: errorMessage(error) });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, showDiff, selectedPath, selectedTimestamp, previousVersion]);

  const selectVersion = useCallback((timestamp: string) => {
    setSelectedTimestamp(timestamp);
    setRestoreError(null);
    setRestoredAt(null);
  }, []);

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
      await loadVersions(selectedPath);
      return true;
    } catch (error) {
      setRestoreError(errorMessage(error));
      return false;
    } finally {
      setIsRestoring(false);
    }
  }, [selectedPath, selectedTimestamp, loadVersions]);

  const reloadPreview = useCallback(() => {
    setPreviewNonce((nonce) => nonce + 1);
  }, []);

  const retryLists = useCallback(() => {
    setListsNonce((nonce) => nonce + 1);
  }, []);

  return {
    files,
    filesStatus,
    filesError,
    filteredFiles,
    searchQuery,
    setSearchQuery,
    selectedPath,
    setSelectedPath,
    versions,
    versionsStatus,
    versionsError,
    selectedVersion,
    selectedTimestamp,
    selectVersion,
    previousVersion,
    hasOlderVersion: previousVersion !== null,
    preview,
    reloadPreview,
    showDiff,
    setShowDiff,
    diff,
    isRestoring,
    restoreError,
    restoredAt,
    restoreSelected,
    retryLists,
  };
}
