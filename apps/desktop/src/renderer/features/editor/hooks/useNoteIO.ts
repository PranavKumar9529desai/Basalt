import { useMemo, useState } from "react";
import type { PastePolicy } from "@workspace/views";
import type { SaveStatus } from "../types";
import { createNoteIO } from "../lib/noteIO";
import { useLatestRef } from "./useLatestRef";

/**
 * useNoteIO — the React state half of note file I/O; the typed query wrappers and
 * single-flight dedup live in the stateless `createNoteIO` service
 * (`lib/noteIO.ts`), injected with these two UI setters. Owns NO document
 * state: the document lives in CodeMirror (per-tab EditorStates owned by
 * EditorView). This hook only owns the status line + save-status state the
 * editor surface renders and mirrors backlinks into the active-note store.
 */
export function useNoteIO(
  getPastePolicy?: () => Pick<PastePolicy, "pasteMediaFetch">,
  refreshTree?: () => Promise<void>,
  getActiveNote?: () => { path: string; name: string } | null,
) {
  const [status, setStatus] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("saved");
  // The controller keeps the first `io` for the pane's whole life, so the
  // policy must be read through a ref: the shell hands in a fresh closure and
  // each paste must see the current setting.
  const policyRef = useLatestRef(getPastePolicy);

  const io = useMemo(
    () =>
      createNoteIO({
        setStatus,
        setSaveStatus,
        getPastePolicy: () => policyRef.current?.(),
        refreshTree,
        getActiveNote,
      }),
    [getActiveNote, policyRef, refreshTree],
  );

  return { ...io, status, saveStatus };
}
