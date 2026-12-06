import type { LeafMode } from "@workspace/utils";

/** A tree note chosen for opening (or instant-create, which flags a one-time
 * title-rename flow). */
interface NoteSelection {
  name: string;
  path: string;
  /** Transient: enter the note's title-rename flow once on open (note creation). */
  renameOnOpen?: boolean;
  /** Obsidian leaf resolution; instant-creates open a new tab. */
  mode?: LeafMode;
  /**
   * Explicit view type. Instant-creators pass what they just created
   * ("kanban" / "canvas" / "drawing" / "calendar").
   */
  viewType?: string;
}

/** A tree item chosen for renaming — cross-feature rename is delegated to the
 *  caller (`shared/actions/workspaceActions`) via `onRenameNode`: it decides notes vs
 *  folders/attachments, refreshes the tree, and repoints open tabs. */
export interface RenameTarget {
  path: string;
  name: string;
  isFolder: boolean;
}

/** The note-open surface the vault controller talks to (tabs-adjacent wiring
 * owned by the caller). */
export interface VaultNoteController {
  selected: NoteSelection | null;
  loadNote: (note: NoteSelection) => void | Promise<void>;
  closeNote: () => void;
}
