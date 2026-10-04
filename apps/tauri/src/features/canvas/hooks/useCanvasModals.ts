// Note/asset picker state for the canvas toolbar. Selection handlers build
// the node through the scene's kind registry (`file` kind), so the file's
// shape (path, media dimensions) stays in one place.

import { useCallback, useState } from "react";
import type { CanvasScene } from "../lib/scene";

export interface UseCanvasModalsOptions {
  scene: CanvasScene;
}

export function useCanvasModals({ scene }: UseCanvasModalsOptions) {
  const [isNotePickerOpen, setIsNotePickerOpen] = useState(false);
  const [isAssetPickerOpen, setIsAssetPickerOpen] = useState(false);

  const addFileNode = useCallback(
    (filePath: string, fileType?: "image" | "audio" | "file") => {
      scene.addNode(
        "file",
        undefined,
        {
          file: filePath,
          fileType,
        },
      );
    },
    [scene],
  );
  const handleSelectNote = useCallback(
    (note: { name: string; path: string }) => {
      addFileNode(note.path);
    },
    [addFileNode],
  );

  const handleSelectAsset = useCallback(
    (asset: { rel_path: string; abs_path: string; file_type: string }) => {
      addFileNode(
        asset.rel_path || asset.abs_path,
        asset.file_type === "image"
          ? "image"
          : asset.file_type === "audio"
            ? "audio"
            : "file",
      );
    },
    [addFileNode],
  );

  return {
    isNotePickerOpen,
    setIsNotePickerOpen,
    isAssetPickerOpen,
    setIsAssetPickerOpen,
    handleSelectNote,
    handleSelectAsset,
  };
}
