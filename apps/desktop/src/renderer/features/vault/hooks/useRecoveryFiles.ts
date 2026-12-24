import { useCallback, useEffect, useRef, useState } from "react";
import { expectSuccess, suggestFiles } from "@workspace/platform";
import { getViewEndpoints } from "@workspace/views";
import { useViewServices } from "@workspace/views/react";
import { errorMessage, mergeRecoveryFiles } from "../lib/recovery";
import type { RecoveryListStatus } from "../types";

/** The vault is the search space; the cap only bounds a pathological vault. */
const FILE_LIMIT = 10_000;

/**
 * Every file in the vault, ranked by the same `suggest` mode the quick
 * switcher uses. `searchFiles` lives behind the search feature's boundary, so
 * this uses the shared suggest transport with the same arguments.
 */
async function queryVault(query: string): Promise<string[]> {
  const suggestions = await suggestFiles(getViewEndpoints(), {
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
 * The left column's file search over the whole vault plus all recovery-tracked
 * text leaves (including `.base` files and deleted leaves). Opening also
 * flushes throttled snapshots and reclaims expired ones so timelines reflect
 * the latest edit.
 */
export function useRecoveryFiles(
  open: boolean,
  initialPath?: string | null,
): RecoveryFiles {
  const queries =
    useViewServices().endpoints?.queries ?? getViewEndpoints().queries;
  const [files, setFiles] = useState<string[]>([]);
  const [status, setStatus] = useState<RecoveryListStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [query, setQueryState] = useState("");
  const [selectedPath, setSelectedPath] = useState("");
  const [nonce, setNonce] = useState(0);
  const seq = useRef(0);
  const recoveryListPromiseRef = useRef<Promise<string[]>>(Promise.resolve([]));

  useEffect(() => {
    if (!open) {
      setFiles([]);
      setStatus("idle");
      setError(null);
      setQueryState("");
      setSelectedPath("");
      recoveryListPromiseRef.current = Promise.resolve([]);
      return;
    }
    const current = ++seq.current;
    setStatus("loading");
    setError(null);
    setSelectedPath(initialPath ?? "");

    const flushAndList = Promise.allSettled([
      queries.flush_recovery_snapshots().then(expectSuccess),
      queries.purge_expired_versions().then(expectSuccess),
    ]).then(() =>
      queries
        .list_recovery_files()
        .then(expectSuccess)
        .then((listed) => (Array.isArray(listed) ? listed : []))
        .catch(() => [] as string[]),
    );
    recoveryListPromiseRef.current = flushAndList;

    void Promise.all([queryVault(""), flushAndList])
      .then(([suggested, listed]) => {
        if (current !== seq.current) return;
        setFiles(mergeRecoveryFiles(suggested, listed, ""));
        setStatus("ready");
      })
      .catch((caught: unknown) => {
        if (current !== seq.current) return;
        setStatus("error");
        setError(errorMessage(caught));
      });
  }, [open, initialPath, nonce, queries]);

  const setQuery = useCallback((value: string) => {
    setQueryState(value);
    setSelectedPath("");
    const current = ++seq.current;
    setStatus("loading");
    setError(null);
    void Promise.all([queryVault(value), recoveryListPromiseRef.current])
      .then(([suggested, listed]) => {
        if (current !== seq.current) return;
        setFiles(mergeRecoveryFiles(suggested, listed, value));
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
