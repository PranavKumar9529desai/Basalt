import { FilePicker } from "@workspace/ui/components/file-picker";
import { usePickerServices } from "@workspace/views";
import { useMemo, useState } from "react";

export interface AssetPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (path: string, fileType?: string) => void;
}

const KINDS = ["all", "image", "video", "audio", "document", "other"] as const;

/** The canvas's instance of the shared file picker, scoped to assets. */
export function AssetPickerModal({
  isOpen,
  onClose,
  onSelect,
}: AssetPickerModalProps) {
  const { listAssets } = usePickerServices();
  const [kind, setKind] = useState("all");
  const source = useMemo(
    () => ({
      query: (query: string) => listAssets(query, kind),
      placeholder: "Search media or asset in vault...",
      emptyLabel: "No media found in vault",
      idPrefix: "canvas-asset-picker",
      kinds: KINDS,
      kind,
      onKindChange: (value: string) => setKind(value),
    }),
    [listAssets, kind],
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
