import { useMemo, useState } from "react";
import type { SaveStatus } from "../types";
import { createNoteIO } from "../lib/noteIO";

/**
 * useNoteIO — the React state half of note file I/O; the invoke wrappers and
 * single-flight dedup live in the stateless `createNoteIO` service
 * (`lib/noteIO.ts`), injected with these two UI setters. Owns NO document
 * state: the document lives in CodeMirror (per-tab EditorStates owned by
 * EditorView). This hook only owns the status line + save-status state the
 * editor surface renders and mirrors backlinks into the active-note store.
 */
export function useNoteIO() {
  const [status, setStatus] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("saved");

  const io = useMemo(() => createNoteIO({ setStatus, setSaveStatus }), []);

  return { ...io, status, saveStatus };
}
