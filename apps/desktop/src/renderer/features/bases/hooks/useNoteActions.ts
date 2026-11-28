import { useCallback } from "react";
import { expectSuccess, queries } from "@workspace/platform";
import { useViewServices } from "@workspace/views";

/**
 * The only place Bases talks to notes: `openNote` routes through the leaf
 * services (the app's single open path), while read/save wrap raw I/O for the
 * cell editor.
 */
export function useNoteActions() {
  const services = useViewServices();

  const openNote = useCallback(
    (path: string) => {
      void services.openNote(path, { mode: "current" });
    },
    [services],
  );

  const readNote = useCallback((path: string) => {
    return queries.open_note({ path }).then(expectSuccess);
  }, []);

  const saveNote = useCallback((path: string, content: string) => {
    return queries.save_note({ path, content }).then(expectSuccess);
  }, []);

  return { openNote, readNote, saveNote };
}
