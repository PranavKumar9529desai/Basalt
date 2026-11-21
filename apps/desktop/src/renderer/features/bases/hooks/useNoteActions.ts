import { useCallback } from "react";
import { invoke } from "@workspace/platform";

/** The only place Bases talks to note I/O — components call these callbacks. */
export function useNoteActions() {
  const openNote = useCallback((path: string) => {
    void invoke("open_note", { path });
  }, []);

  const readNote = useCallback((path: string) => {
    return invoke<string>("open_note", { path });
  }, []);

  const saveNote = useCallback((path: string, content: string) => {
    return invoke("save_note", { path, content });
  }, []);

  return { openNote, readNote, saveNote };
}
