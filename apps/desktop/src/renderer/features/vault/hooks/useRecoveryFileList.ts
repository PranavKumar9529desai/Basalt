import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@workspace/platform";
import { errorMessage } from "../lib/recovery";
import type { RecoveryListStatus } from "../types";

export interface RecoveryFileList {
  files: string[];
  filteredFiles: string[];
  status: RecoveryListStatus;
  error: string | null;
  searchQuery: string;
  setSearchQuery: (value: string) => void;
  selectedPath: string;
  setSelectedPath: (path: string) => void;
  retry: () => void;
}

/**
 * Files with snapshots for the open dialog. Opening flushes notes waiting on
 * the throttle window and reclaims expired versions before listing, so the
 * list reflects what the user just edited. A refresh keeps the selection
 * unless that note lost its history; a dialog opened for a note selects it
 * once the list confirms it.
 */
export function useRecoveryFileList(
  open: boolean,
  initialPath?: string | null,
): RecoveryFileList {
  const [files, setFiles] = useState<string[]>([]);
  const [status, setStatus] = useState<RecoveryListStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedPath, setSelectedPath] = useState("");
  const [nonce, setNonce] = useState(0);

  const initialPathRef = useRef(initialPath);
  initialPathRef.current = initialPath;
  const selectedPathRef = useRef("");
  selectedPathRef.current = selectedPath;

  useEffect(() => {
    if (!open) {
      setFiles([]);
      setStatus("idle");
      setError(null);
      setSelectedPath("");
      setSearchQuery("");
      return;
    }
    let cancelled = false;
    const applyPaths = (paths: string[], selectInitial: boolean) => {
      setFiles(paths);
      const wanted = initialPathRef.current;
      if (selectInitial && wanted && paths.includes(wanted)) {
        setSelectedPath(wanted);
      } else if (
        selectedPathRef.current &&
        !paths.includes(selectedPathRef.current)
      ) {
        setSelectedPath("");
      }
    };
    setStatus("loading");
    setError(null);
    void (async () => {
      // Listing first keeps the dialog usable while a write command is busy.
      const paths = await invoke<string[]>("list_recovery_files");
      if (cancelled) return;
      applyPaths(paths, true);
      setStatus("ready");
      const maintenance = await Promise.allSettled([
        invoke("flush_recovery_snapshots"),
        invoke("purge_expired_versions"),
      ]);
      maintenance.forEach((outcome, index) => {
        if (outcome.status === "rejected") {
          console.error(
            `[useRecoveryFileList] ${index === 0 ? "flush" : "purge"} failed:`,
            outcome.reason,
          );
        }
      });
      // Flush can add rows for notes edited inside the throttle window and
      // purge can drop expired ones, so one re-read keeps the list honest.
      const refreshed = await invoke<string[]>("list_recovery_files").catch(
        () => null,
      );
      if (!cancelled && refreshed) applyPaths(refreshed, false);
    })().catch((caught: unknown) => {
      if (cancelled) return;
      setStatus("error");
      setError(errorMessage(caught));
    });
    return () => {
      cancelled = true;
    };
  }, [open, nonce]);

  const filteredFiles = useMemo(() => {
    if (!searchQuery) return files;
    const query = searchQuery.toLowerCase();
    return files.filter((path) => path.toLowerCase().includes(query));
  }, [files, searchQuery]);

  const retry = useCallback(() => setNonce((current) => current + 1), []);

  return {
    files,
    filteredFiles,
    status,
    error,
    searchQuery,
    setSearchQuery,
    selectedPath,
    setSelectedPath,
    retry,
  };
}
