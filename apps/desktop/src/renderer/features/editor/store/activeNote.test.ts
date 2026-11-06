import { describe, expect, it, vi } from "vitest";
import type { EditorView } from "@codemirror/view";
import type { EditorSelection } from "@codemirror/state";

import { useActiveNoteStore, useLightboxStore } from "./activeNote";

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

describe("useLightboxStore", () => {
  it("opens, changes active index, and closes with focus restoration", () => {
    const focusMock = vi.fn();
    const dispatchMock = vi.fn();
    const mockView = {
      focus: focusMock,
      dispatch: dispatchMock,
      dom: { isConnected: true } as HTMLElement,
    } as unknown as EditorView;
    const items = [
      { url: "asset://a.png", target: "a.png" },
      { url: "asset://b.png", target: "b.png" },
    ];

    useLightboxStore.getState().openLightbox(items, 0, undefined, {
      view: mockView,
      selection: { anchor: 5, head: 5 } as unknown as EditorSelection,
    });

    expect(useLightboxStore.getState().isOpen).toBe(true);
    expect(useLightboxStore.getState().items).toHaveLength(2);
    expect(useLightboxStore.getState().activeIndex).toBe(0);

    useLightboxStore.getState().setActiveIndex(1);
    expect(useLightboxStore.getState().activeIndex).toBe(1);

    useLightboxStore.getState().closeLightbox();
    expect(useLightboxStore.getState().isOpen).toBe(false);
    expect(focusMock).toHaveBeenCalled();
    expect(dispatchMock).toHaveBeenCalledWith({
      selection: { anchor: 5, head: 5 },
      scrollIntoView: true,
    });
  });
});
