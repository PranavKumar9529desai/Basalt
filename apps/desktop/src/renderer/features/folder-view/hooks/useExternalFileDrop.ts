import { useCallback, useMemo, useRef, useState, type DragEvent as ReactDragEvent } from "react";
import { useViewServices } from "@workspace/views/react";
import { importDroppedFiles } from "../lib/importDroppedFiles";

/** True when the drag payload carries OS files rather than internal app data. */
export function hasFilePayload(dataTransfer: DataTransfer | null): boolean {
  if (!dataTransfer) return false;
  return Array.from(dataTransfer.types ?? []).includes("Files");
}

export interface ExternalFileDropHandlers {
  onDragEnter: (event: ReactDragEvent<HTMLElement>) => void;
  onDragOver: (event: ReactDragEvent<HTMLElement>) => void;
  onDragLeave: (event: ReactDragEvent<HTMLElement>) => void;
  onDrop: (event: ReactDragEvent<HTMLElement>) => void;
}

interface UseExternalFileDropOptions {
  /** Vault-relative destination folder; `undefined` disables file drops. */
  folderPath?: string;
  refresh: () => Promise<void>;
  onError?: (message: string) => void;
}

/**
 * HTML5 `Files` drop handling for a folder surface. Returns a drag-over flag
 * for the overlay and handlers that import drops into `folderPath`.
 */
export function useExternalFileDrop({
  folderPath,
  refresh,
  onError,
}: UseExternalFileDropOptions) {
  const services = useViewServices();
  const [isDragOver, setIsDragOver] = useState(false);
  const depthRef = useRef(0);
  const enabled = folderPath !== undefined;

  const importFiles = useCallback(
    async (files: readonly File[], targetFolder = folderPath) => {
      if (targetFolder === undefined || files.length === 0) return;
      try {
        await importDroppedFiles(files, targetFolder, refresh, services);
      } catch (error) {
        onError?.(String(error));
      }
    },
    [folderPath, onError, refresh, services],
  );

  const reset = useCallback(() => {
    depthRef.current = 0;
    setIsDragOver(false);
  }, []);

  const handlers = useMemo<ExternalFileDropHandlers>(
    () => ({
      onDragEnter: (event) => {
        if (!enabled || !hasFilePayload(event.dataTransfer)) return;
        event.preventDefault();
        depthRef.current += 1;
        setIsDragOver(true);
      },
      onDragOver: (event) => {
        if (!enabled || !hasFilePayload(event.dataTransfer)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
      },
      onDragLeave: (event) => {
        if (!enabled || !hasFilePayload(event.dataTransfer)) return;
        depthRef.current = Math.max(0, depthRef.current - 1);
        if (depthRef.current === 0) setIsDragOver(false);
      },
      onDrop: (event) => {
        if (!enabled || !hasFilePayload(event.dataTransfer)) return;
        event.preventDefault();
        reset();
        const files = Array.from(event.dataTransfer.files ?? []);
        void importFiles(files);
      },
    }),
    [enabled, importFiles, reset],
  );

  return { isDragOver, handlers, importFiles };
}
