import type { PickerCandidate } from "@workspace/ui/components/file-picker";

/** Canonical candidate sources for file pickers, installed by the shell. */
export interface PickerServices {
  /** Notes ranked by the suggest index. */
  searchNotes: (query: string) => Promise<PickerCandidate[]>;
  /** Vault assets filtered by asset kind. */
  listAssets: (query: string, kind?: string) => Promise<PickerCandidate[]>;
}
