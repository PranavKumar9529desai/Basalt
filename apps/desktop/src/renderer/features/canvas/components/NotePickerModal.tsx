import { FilePicker } from "@workspace/ui/components/file-picker";
import { usePickerServices } from "@workspace/views/react";
import { useMemo } from "react";

export interface NotePickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (path: string) => void;
}

/** The canvas's instance of the shared file picker, scoped to notes. */
export function NotePickerModal({
  isOpen,
  onClose,
  onSelect,
}: NotePickerModalProps) {
  const { searchNotes } = usePickerServices();
  const source = useMemo(
    () => ({
      query: searchNotes,
      placeholder: "Search note to add to canvas...",
      emptyLabel: "No matching notes found",
      idPrefix: "canvas-note-picker",
    }),
    [searchNotes],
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
