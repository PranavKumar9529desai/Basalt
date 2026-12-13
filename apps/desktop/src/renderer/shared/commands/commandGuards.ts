import { getAppRuntime } from "../actions/appRuntimeRef";
import { getActiveNote, type ActiveNote } from "../hooks/useActiveNote";

/** Palette availability for commands that act on the active note. */
export function hasActiveNote(): boolean {
  return getActiveNote() !== null;
}

/** Palette availability for commands that act on an open vault. */
export function hasVault(): boolean {
  return Boolean(getAppRuntime()?.vaultPath);
}

export function hasActiveNoteAndVault(): boolean {
  return hasActiveNote() && hasVault();
}

/** Run an active-note command body, logging failures with the caller's label. */
export async function withActiveNote(
  failureMessage: string,
  action: (note: ActiveNote) => Promise<void>,
): Promise<void> {
  const note = getActiveNote();
  if (!note) return;
  try {
    await action(note);
  } catch (err) {
    console.error(failureMessage, err);
  }
}
