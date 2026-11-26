import { appEventBridge } from "../events";
import { getActiveNote } from "../hooks/useActiveNote";

/** Palette availability for commands that act on the active note. */
export function hasActiveNote(): boolean {
  return getActiveNote() !== null;
}

/** Palette availability for commands that act on an open vault. */
export function hasVault(): boolean {
  return Boolean(appEventBridge.sessionVaultPath);
}

export function hasActiveNoteAndVault(): boolean {
  return hasActiveNote() && hasVault();
}
