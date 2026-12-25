import { signal, DisposableStore, type ReadonlySignal } from "@workspace/utils/pure";
import type { ViewServices } from "@workspace/views";
import { importDroppedFiles } from "./importDroppedFiles";

/** True when the drag payload carries OS files rather than internal app data. */
export function hasFilePayload(
  dataTransfer: DataTransfer | null,
): boolean {
  if (!dataTransfer) return false;
  return Array.from(dataTransfer.types ?? []).includes("Files");
}

export interface ExternalFileDropOptions {
  /** Vault-relative destination folder; `undefined` disables file drops. */
  folderPath?: string;
  refresh: () => Promise<void>;
  onError?: (message: string) => void;
  services?: Pick<ViewServices, "refreshVaultTree" | "runPathMove">;
  /** Stop bubbling so a nested card owns its own folder drop. */
  stopPropagation?: boolean;
}

export interface ExternalFileDropHandle {
  readonly isDragOver: ReadonlySignal<boolean>;
  attach(element: HTMLElement, folderPath?: string): void;
  detach(): void;
  destroy(): void;
}

/**
 * HTML5 `Files` drop handling for a folder surface or folder card. Owns its
 * drag-depth counter and exposes a signal for the overlay/ring state.
 */
export function createExternalFileDrop(
  options: ExternalFileDropOptions,
): ExternalFileDropHandle {
  const isDragOver = signal(false);
  let attachedStore: DisposableStore | null = null;
  let depth = 0;
  let activeFolderPath = options.folderPath;

  const reset = () => {
    depth = 0;
    isDragOver.set(false);
  };

  const importFiles = async (
    files: readonly File[],
    targetFolder = activeFolderPath,
  ) => {
    if (targetFolder === undefined || files.length === 0) return;
    try {
      await importDroppedFiles(
        files,
        targetFolder,
        options.refresh,
        options.services,
      );
    } catch (error) {
      options.onError?.(String(error));
    }
  };

  const onDragEnter = (event: DragEvent) => {
    if (activeFolderPath === undefined || !hasFilePayload(event.dataTransfer)) {
      return;
    }
    if (options.stopPropagation) event.stopPropagation();
    event.preventDefault();
    depth += 1;
    isDragOver.set(true);
  };
  const onDragOver = (event: DragEvent) => {
    if (activeFolderPath === undefined || !hasFilePayload(event.dataTransfer)) {
      return;
    }
    if (options.stopPropagation) event.stopPropagation();
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  };
  const onDragLeave = (event: DragEvent) => {
    if (activeFolderPath === undefined || !hasFilePayload(event.dataTransfer)) {
      return;
    }
    if (options.stopPropagation) event.stopPropagation();
    depth = Math.max(0, depth - 1);
    if (depth === 0) isDragOver.set(false);
  };
  const onDrop = (event: DragEvent) => {
    if (activeFolderPath === undefined || !hasFilePayload(event.dataTransfer)) {
      return;
    }
    if (options.stopPropagation) event.stopPropagation();
    event.preventDefault();
    reset();
    const files = Array.from(event.dataTransfer?.files ?? []);
    void importFiles(files);
  };

  const detach = () => {
    attachedStore?.dispose();
    attachedStore = null;
    reset();
  };

  return {
    isDragOver,
    attach(element, folderPath) {
      detach();
      activeFolderPath = folderPath ?? options.folderPath;
      const store = new DisposableStore();
      attachedStore = store;
      store.addEventListener(element, "dragenter", onDragEnter);
      store.addEventListener(element, "dragover", onDragOver);
      store.addEventListener(element, "dragleave", onDragLeave);
      store.addEventListener(element, "drop", onDrop);
    },
    detach,
    destroy() {
      detach();
    },
  };
}
