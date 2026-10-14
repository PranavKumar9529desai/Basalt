import { useState, useEffect, useCallback, useMemo } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { DeletedFileMeta } from "../types";

export function useFileRecovery(open: boolean, initialPath?: string | null) {
  const [paths, setPaths] = useState<string[]>([]);
  const [selectedPath, setSelectedPath] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState("");
  const [files, setFiles] = useState<DeletedFileMeta[]>([]);
  const [selectedFile, setSelectedFile] = useState<DeletedFileMeta | null>(null);
  const [previewContent, setPreviewContent] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    invoke<string[]>("list_all_deleted_file_paths")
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
      .catch((error) => {
        console.error("[useFileRecovery] Failed to list deleted files:", error);
      });
    return () => {
      cancelled = true;
    };
  }, [open, initialPath]);

  useEffect(() => {
    if (!open || !selectedPath) {
      setFiles([]);
      setSelectedFile(null);
      setPreviewContent(null);
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    invoke<DeletedFileMeta[]>("list_deleted_files", { path: selectedPath })
      .then((list) => {
        if (cancelled) return;
        setFiles(list);
        setSelectedFile(list[0] ?? null);
      })
      .catch((error) => {
        console.error("[useFileRecovery] Failed to load deleted files:", error);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, selectedPath]);

  useEffect(() => {
    if (!open || !selectedPath || !selectedFile) {
      setPreviewContent(null);
      return;
    }
    let cancelled = false;
    invoke<string | null>("get_deleted_file", {
      path: selectedPath,
      timestamp: selectedFile.timestamp,
    })
      .then((content) => {
        if (!cancelled) setPreviewContent(content);
      })
      .catch((error) => {
        console.error("[useFileRecovery] Failed to preview deleted file:", error);
      });
    return () => {
      cancelled = true;
    };
  }, [open, selectedPath, selectedFile]);

  const filteredPaths = useMemo(() => {
    if (!searchQuery) return paths;
    const query = searchQuery.toLowerCase();
    return paths.filter((path) => path.toLowerCase().includes(query));
  }, [paths, searchQuery]);

  const restoreDeletedFile = useCallback(
    async (path: string, timestamp: number): Promise<boolean> => {
      setIsRestoring(true);
      try {
        await invoke("restore_deleted_file", { path, timestamp });
        return true;
      } catch (error) {
        console.error("[useFileRecovery] Restore failed:", error);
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
    files,
    selectedFile,
    setSelectedFile,
    previewContent,
    isLoading,
    isRestoring,
    restoreDeletedFile,
  };
}
