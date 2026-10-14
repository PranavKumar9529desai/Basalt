import { useState, useEffect, useCallback, useMemo } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { FileRecoveryMeta } from "../types";

export function useFileRecovery(open: boolean, initialPath?: string | null) {
  const [paths, setPaths] = useState<string[]>([]);
  const [selectedPath, setSelectedPath] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState("");
  const [snapshots, setSnapshots] = useState<FileRecoveryMeta[]>([]);
  const [selectedSnapshot, setSelectedSnapshot] =
    useState<FileRecoveryMeta | null>(null);
  const [previewContent, setPreviewContent] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    invoke<string[]>("list_all_file_recovery_paths")
      .then((all) => {
        if (cancelled) return;
        setPaths(all);
        const resolved =
          initialPath && all.includes(initialPath)
            ? initialPath
            : all.length > 0
              ? all[0]
              : "";
        setSelectedPath(resolved);
      })
      .catch((err) => {
        console.error("[useFileRecovery] Failed to list paths:", err);
      });
    return () => {
      cancelled = true;
    };
  }, [open, initialPath]);

  useEffect(() => {
    if (!open || !selectedPath) {
      setSnapshots([]);
      setSelectedSnapshot(null);
      setPreviewContent(null);
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    invoke<FileRecoveryMeta[]>("list_file_recovery_snapshots", {
      path: selectedPath,
    })
      .then((list) => {
        if (cancelled) return;
        setSnapshots(list);
        setSelectedSnapshot(list.length > 0 ? list[0] : null);
      })
      .catch((err) => {
        console.error("[useFileRecovery] Failed to load snapshots:", err);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, selectedPath]);

  useEffect(() => {
    if (!open || !selectedPath || !selectedSnapshot) {
      setPreviewContent(null);
      return;
    }
    let cancelled = false;
    invoke<string | null>("get_file_recovery_snapshot", {
      path: selectedPath,
      timestamp: selectedSnapshot.timestamp,
    })
      .then((content) => {
        if (cancelled) return;
        setPreviewContent(content);
      })
      .catch((err) => {
        console.error(
          "[useFileRecovery] Failed to get snapshot content:",
          err,
        );
      });
    return () => {
      cancelled = true;
    };
  }, [open, selectedPath, selectedSnapshot]);

  const filteredPaths = useMemo(() => {
    if (!searchQuery) return paths;
    const q = searchQuery.toLowerCase();
    return paths.filter((p) => p.toLowerCase().includes(q));
  }, [paths, searchQuery]);

  const restoreSnapshot = useCallback(
    async (path: string, content: string): Promise<boolean> => {
      setIsRestoring(true);
      try {
        await invoke("save_note", { path, content });
        return true;
      } catch (err) {
        console.error("[useFileRecovery] Restore failed:", err);
        return false;
      } finally {
        setIsRestoring(false);
      }
    },
    [],
  );

  return {
    paths,
    filteredPaths,
    selectedPath,
    setSelectedPath,
    searchQuery,
    setSearchQuery,
    snapshots,
    selectedSnapshot,
    setSelectedSnapshot,
    previewContent,
    isLoading,
    isRestoring,
    restoreSnapshot,
  };
}
