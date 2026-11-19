import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@workspace/platform";
import type { Suggestion } from "@workspace/platform";
import { errorMessage } from "../lib/recovery";
import type { RecoveryListStatus } from "../types";

/** The vault is the search space; the cap only bounds a pathological vault. */
const FILE_LIMIT = 10_000;

/**
 * Every file in the vault, ranked by the same `suggest` mode the quick
 * switcher uses. `searchFiles` lives behind the search feature's boundary, so
 * this calls the command the feature calls, with the same arguments.
 */
async function queryVault(query: string): Promise<string[]> {
  const suggestions = await invoke<Suggestion[]>("suggest", {
    query,
    mode: "open",
    limit: FILE_LIMIT,
  });
  return suggestions.map((suggestion) => suggestion.path);
}

export interface RecoveryFiles {
  files: string[];
  status: RecoveryListStatus;
  error: string | null;
  query: string;
  setQuery: (value: string) => void;
  selectedPath: string;
  selectPath: (path: string) => void;
  retry: () => void;
}

/**
 * The left column's file search over the whole vault. Opening also flushes
 * throttled snapshots and reclaims expired ones so timelines reflect the
 * latest edit.
 */
export function useRecoveryFiles(
  open: boolean,
  initialPath?: string | null,
): RecoveryFiles {
  const [files, setFiles] = useState<string[]>([]);
  const [status, setStatus] = useState<RecoveryListStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [query, setQueryState] = useState("");
  const [selectedPath, setSelectedPath] = useState("");
  const [nonce, setNonce] = useState(0);
  const seq = useRef(0);

  useEffect(() => {
    if (!open) {
      setFiles([]);
      setStatus("idle");
      setError(null);
      setQueryState("");
      setSelectedPath("");
      return;
    }
    const current = ++seq.current;
    setStatus("loading");
    setError(null);
    setSelectedPath(initialPath ?? "");
    void queryVault("")
      .then((paths) => {
        if (current !== seq.current) return;
        setFiles(paths);
        setStatus("ready");
      })
      .catch((caught: unknown) => {
        if (current !== seq.current) return;
        setStatus("error");
        setError(errorMessage(caught));
      });
    void Promise.allSettled([
      invoke("flush_recovery_snapshots"),
      invoke("purge_expired_versions"),
    ]);
  }, [open, initialPath, nonce]);

  const setQuery = useCallback((value: string) => {
    setQueryState(value);
    setSelectedPath("");
    const current = ++seq.current;
    setStatus("loading");
    setError(null);
    void queryVault(value)
      .then((paths) => {
        if (current !== seq.current) return;
        setFiles(paths);
        setStatus("ready");
      })
      .catch((caught: unknown) => {
        if (current !== seq.current) return;
        setStatus("error");
        setError(errorMessage(caught));
      });
  }, []);

  const selectPath = useCallback((path: string) => {
    setSelectedPath(path);
  }, []);

  const retry = useCallback(() => setNonce((value) => value + 1), []);

  return {
    files,
    status,
    error,
    query,
    setQuery,
    selectedPath,
    selectPath,
    retry,
  };
}
