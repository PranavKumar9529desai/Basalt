import {
  createFilePickerSurface,
  type FilePickerSurface,
  type PickerSource,
} from "@workspace/ui/components/file-picker";
import type {
  CanvasNativeViewServices,
  CanvasPickerPlacement,
} from "./viewTypes";

const ASSET_KINDS = ["all", "image", "video", "audio", "document"] as const;

export interface CanvasPickerCallbacks {
  readonly onSelectNote: (path: string, target: CanvasPickerPlacement) => void;
  readonly onSelectAsset: (
    path: string,
    fileType: string | undefined,
    target: CanvasPickerPlacement,
  ) => void;
}

export interface CanvasPickers {
  openNote(target?: CanvasPickerPlacement): void;
  openAsset(target?: CanvasPickerPlacement): void;
  closeAll(): void;
  destroy(): void;
}

export function createCanvasPickers(
  services: CanvasNativeViewServices,
  callbacks: CanvasPickerCallbacks,
): CanvasPickers {
  let destroyed = false;
  let noteOpen = false;
  let assetOpen = false;
  let noteTarget: CanvasPickerPlacement | undefined;
  let assetTarget: CanvasPickerPlacement | undefined;
  let assetKind = "all";
  let assetSurface: FilePickerSurface | null = null;

  const noteSource: PickerSource = {
    query: (text) =>
      services.searchNotes ? services.searchNotes(text) : Promise.resolve([]),
    placeholder: "Search note to add to canvas...",
    emptyLabel: "No matching notes found",
    idPrefix: "canvas-note-picker",
  };

  const makeAssetSource = (): PickerSource => ({
    query: (text) =>
      services.listAssets
        ? services.listAssets(text, assetKind)
        : Promise.resolve([]),
    placeholder: "Search media or asset in vault...",
    emptyLabel: "No media found in vault",
    idPrefix: "canvas-asset-picker",
    kinds: ASSET_KINDS,
    kind: assetKind,
    onKindChange: (value: string) => {
      if (destroyed || value === assetKind) return;
      assetKind = value;
      assetSurface?.update({ source: makeAssetSource() });
    },
  });

  const closeNote = (): void => {
    if (!noteOpen) return;
    noteOpen = false;
    noteTarget = undefined;
    noteSurface.update({ open: false });
  };

  const closeAsset = (): void => {
    if (!assetOpen) return;
    assetOpen = false;
    assetTarget = undefined;
    assetSurface?.update({ open: false });
  };

  const noteSurface = createFilePickerSurface({
    open: false,
    source: noteSource,
    onConfirm: (candidate) => {
      const target = noteTarget ?? {};
      noteTarget = undefined;
      if (!destroyed) callbacks.onSelectNote(candidate.id, target);
    },
    onClose: () => closeNote(),
  });

  assetSurface = createFilePickerSurface({
    open: false,
    source: makeAssetSource(),
    onConfirm: (candidate) => {
      const target = assetTarget ?? {};
      assetTarget = undefined;
      if (!destroyed) {
        callbacks.onSelectAsset(candidate.id, candidate.badge, target);
      }
    },
    onClose: () => closeAsset(),
  });

  return {
    openNote(target) {
      if (destroyed) return;
      closeAsset();
      noteTarget = target ? { ...target } : {};
      noteOpen = true;
      noteSurface.update({ open: true, source: noteSource });
    },
    openAsset(target) {
      if (destroyed) return;
      closeNote();
      assetTarget = target ? { ...target } : {};
      assetOpen = true;
      assetSurface?.update({ open: true, source: makeAssetSource() });
    },
    closeAll() {
      closeNote();
      closeAsset();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      noteOpen = false;
      assetOpen = false;
      noteTarget = undefined;
      assetTarget = undefined;
      noteSurface.destroy();
      assetSurface?.destroy();
      assetSurface = null;
    },
  };
}
