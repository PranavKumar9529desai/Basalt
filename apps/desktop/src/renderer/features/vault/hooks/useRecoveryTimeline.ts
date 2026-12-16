import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { expectSuccess } from "@workspace/platform";
import { getViewEndpoints } from "@workspace/views";
import { errorMessage, olderVersion } from "../lib/recovery";
import type { RecoveryListStatus, RecoveryVersion } from "../types";

export interface RecoveryTimeline {
  versions: RecoveryVersion[];
  status: RecoveryListStatus;
  error: string | null;
  selectedTimestamp: string | null;
  selectVersion: (timestamp: string) => void;
  selectedVersion: RecoveryVersion | null;
  previousVersion: RecoveryVersion | null;
  /** Refetch the selected note's timeline; also used after a restore. */
  reload: () => void;
  retry: () => void;
}

/**
 * The selected note's versions, newest first. `reload` refetches the current
 * selection, so a restore followed by a file switch refetches the new note's
 * timeline instead of overwriting it with the restored note's.
 */
export function useRecoveryTimeline(
  open: boolean,
  selectedPath: string,
): RecoveryTimeline {
  const [versions, setVersions] = useState<RecoveryVersion[]>([]);
  const [status, setStatus] = useState<RecoveryListStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [selectedTimestamp, setSelectedTimestamp] = useState<string | null>(
    null,
  );
  const [nonce, setNonce] = useState(0);
  const epoch = useRef(0);

  const load = useCallback(async (path: string): Promise<RecoveryVersion[]> => {
    const current = ++epoch.current;
    const list = await getViewEndpoints().queries
      .list_recovery_versions({
        path,
      })
      .then(expectSuccess);
    const versions: RecoveryVersion[] = list.map((version) => ({
      ...version,
      reason: version.reason as RecoveryVersion["reason"],
    }));
    if (current !== epoch.current) return versions;
    setVersions(versions);
    setSelectedTimestamp(versions[0]?.timestamp ?? null);
    return versions;
  }, []);

  useEffect(() => {
    if (!open || !selectedPath) {
      setVersions([]);
      setSelectedTimestamp(null);
      setStatus(selectedPath ? "loading" : "idle");
      setError(null);
      return;
    }
    let cancelled = false;
    setStatus("loading");
    setError(null);
    setVersions([]);
    setSelectedTimestamp(null);
    void load(selectedPath)
      .then(() => {
        if (!cancelled) setStatus("ready");
      })
      .catch((caught: unknown) => {
        if (cancelled) return;
        setStatus("error");
        setError(errorMessage(caught));
      });
    return () => {
      cancelled = true;
    };
  }, [open, selectedPath, nonce, load]);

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

  const selectVersion = useCallback((timestamp: string) => {
    setSelectedTimestamp(timestamp);
  }, []);

  const reload = useCallback(() => setNonce((current) => current + 1), []);

  return {
    versions,
    status,
    error,
    selectedTimestamp,
    selectVersion,
    selectedVersion,
    previousVersion,
    reload,
    retry: reload,
  };
}
