import { describe, expect, it } from "vitest";

import { useActiveNoteStore } from "./activeNote";

describe("useActiveNoteStore", () => {
  it("resets doc and selection stats when the active note switches", () => {
    useActiveNoteStore.getState().setActiveNote({ path: "/a.md", name: "a" });
    useActiveNoteStore.getState().setDocStats({ words: 2, characters: 10 });
    useActiveNoteStore
      .getState()
      .setSelectionStats({ words: 1, characters: 5 });

    useActiveNoteStore.getState().setActiveNote({ path: "/b.md", name: "b" });

    expect(useActiveNoteStore.getState().docStats).toBeNull();
    expect(useActiveNoteStore.getState().selectionStats).toBeNull();
  });

  it("keeps stats when the active note is re-set to the same path", () => {
    useActiveNoteStore.getState().setActiveNote({ path: "/a.md", name: "a" });
    useActiveNoteStore.getState().setDocStats({ words: 2, characters: 10 });
    useActiveNoteStore
      .getState()
      .setSelectionStats({ words: 1, characters: 5 });

    useActiveNoteStore.getState().setActiveNote({ path: "/a.md", name: "a" });

    expect(useActiveNoteStore.getState().docStats).toEqual({
      words: 2,
      characters: 10,
    });
    expect(useActiveNoteStore.getState().selectionStats).toEqual({
      words: 1,
      characters: 5,
    });
  });
});
