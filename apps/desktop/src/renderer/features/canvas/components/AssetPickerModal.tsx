import {
  FilePicker,
  type PickerCandidate,
} from "@workspace/ui/components/file-picker";
import { getPickerServices } from "@workspace/views";
import { useCallback, useMemo, useState } from "react";

export interface AssetPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (path: string, fileType?: string) => void;
  listAssets?: (query: string, kind?: string) => Promise<PickerCandidate[]>;
}

const KINDS = ["all", "image", "video", "audio", "document"] as const;

/** The canvas's instance of the shared file picker, scoped to assets. */
export function AssetPickerModal({
  isOpen,
  onClose,
  onSelect,
  listAssets,
}: AssetPickerModalProps) {
  const [kind, setKind] = useState("all");
  const query = useCallback(
    (text: string) => {
      if (listAssets) return listAssets(text, kind);
      const legacy = getPickerServices();
      return legacy ? legacy.listAssets(text, kind) : Promise.resolve([]);
    },
    [listAssets, kind],
  );
  const source = useMemo(
    () => ({
      query,
      placeholder: "Search media or asset in vault...",
      emptyLabel: "No media found in vault",
      idPrefix: "canvas-asset-picker",
      kinds: KINDS,
      kind,
      onKindChange: (value: string) => setKind(value),
    }),
    [query, kind],
  );

  return (
    <FilePicker
      open={isOpen}
      source={source}
      onClose={onClose}
      onConfirm={(candidate) => onSelect(candidate.id, candidate.badge)}
    />
  );
}
