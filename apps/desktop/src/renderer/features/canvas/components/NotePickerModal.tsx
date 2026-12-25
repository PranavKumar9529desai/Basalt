import {
  FilePicker,
  type PickerCandidate,
} from "@workspace/ui/components/file-picker";
import { getPickerServices } from "@workspace/views";
import { useCallback, useMemo } from "react";

export interface NotePickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (path: string) => void;
  searchNotes?: (query: string) => Promise<PickerCandidate[]>;
}

/** The canvas's instance of the shared file picker, scoped to notes. */
export function NotePickerModal({
  isOpen,
  onClose,
  onSelect,
  searchNotes,
}: NotePickerModalProps) {
  const query = useCallback(
    (text: string) => {
      if (searchNotes) return searchNotes(text);
      const legacy = getPickerServices();
      return legacy ? legacy.searchNotes(text) : Promise.resolve([]);
    },
    [searchNotes],
  );
  const source = useMemo(
    () => ({
      query,
      placeholder: "Search note to add to canvas...",
      emptyLabel: "No matching notes found",
      idPrefix: "canvas-note-picker",
    }),
    [query],
  );

  return (
    <FilePicker
      open={isOpen}
      source={source}
      onClose={onClose}
      onConfirm={(candidate) => onSelect(candidate.id)}
    />
  );
}
