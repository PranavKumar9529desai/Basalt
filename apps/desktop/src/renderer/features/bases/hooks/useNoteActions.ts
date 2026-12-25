import {
  openBasesNote,
  openBasesRow,
  readBasesNote,
  saveBasesNote,
} from "../lib/noteActions";

export { captureBasesClick } from "../lib/noteActions";

/**
 * Note-opening actions for tabs/cards/list views. The implementation lives in
 * the React-free `lib/noteActions` module so native toolbar and row surfaces
 * share the exact same open path.
 */
export function useNoteActions() {
  return {
    openNote: openBasesNote,
    openRow: openBasesRow,
    readNote: readBasesNote,
    saveNote: saveBasesNote,
  };
}
