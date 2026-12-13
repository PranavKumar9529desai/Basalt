/**
 * `useBacklinkPanel` — pin selection-freeze (ADR-043 §3) and visibility gating.
 *
 * The panel stops following the active note while its dock tab is pinned and
 * resumes live tracking after unpinning. It also must never ensure backlinks
 * while the hosting dock is collapsed or another tab owns the group.
 */
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BacklinkEntry } from "../../features/vault";

const { activeNoteRef, backlinksState, ensureMock, useBacklinkMentionsMock } =
  vi.hoisted(() => ({
    activeNoteRef: { current: null as { path: string; name: string } | null },
    backlinksState: { byPath: {} as Record<string, BacklinkEntry[]> },
    ensureMock: vi.fn().mockResolvedValue(undefined),
    useBacklinkMentionsMock: vi.fn(),
  }));

vi.mock("../stores/backlinksStore", () => ({
  useBacklinksStore: (
    selector: (state: {
      byPath: Record<string, BacklinkEntry[]>;
      pending: Record<string, boolean>;
      failed: Record<string, boolean>;
      ensure: typeof ensureMock;
    }) => unknown,
  ) =>
    selector({
      byPath: backlinksState.byPath,
      pending: {},
      failed: {},
      ensure: ensureMock,
    }),
}));

vi.mock("../actions/workspaceActions", () => ({
  openNote: vi.fn(),
}));

vi.mock("./useBacklinkMentions", () => ({
  useBacklinkMentions: useBacklinkMentionsMock,
}));

import { useBacklinkPanel } from "./useBacklinkPanel";

function entries(paths: string[]): BacklinkEntry[] {
  return paths.map((path) => ({ path, name: path, mentions: [] }));
}

const fakeLeaf = {
  pinned: false,
  visible: true,
  isVisible: () => fakeLeaf.visible,
  isInSidedock: () => true,
};

vi.mock("./useActiveNote", () => ({
  useActiveNote: () => activeNoteRef.current,
}));

function setNote(note: string | null) {
  activeNoteRef.current = note ? { path: note, name: note } : null;
}

function setBacklinks(byPath: Record<string, BacklinkEntry[]>) {
  backlinksState.byPath = byPath;
}

describe("useBacklinkPanel", () => {
  beforeEach(() => {
    fakeLeaf.pinned = false;
    fakeLeaf.visible = true;
    backlinksState.byPath = {};
    ensureMock.mockClear();
    useBacklinkMentionsMock.mockReturnValue({
      unlinkedMentions: [],
      onLinkMention: vi.fn().mockResolvedValue(false),
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("tracks the active note live while unpinned", async () => {
    setNote("A.md");
    setBacklinks({ "A.md": entries(["a1"]) });
    const { result, rerender } = renderHook(() => useBacklinkPanel(fakeLeaf));
    await waitFor(() =>
      expect(result.current.backlinks).toEqual(entries(["a1"])),
    );

    setNote("B.md");
    setBacklinks({ "B.md": entries(["b1"]) });
    rerender();
    await waitFor(() =>
      expect(result.current.backlinks).toEqual(entries(["b1"])),
    );
  });

  it("freezes on the note active at pin time and stops following", async () => {
    setNote("B.md");
    setBacklinks({ "B.md": entries(["b1"]) });
    const { result, rerender } = renderHook(() => useBacklinkPanel(fakeLeaf));
    await waitFor(() =>
      expect(result.current.backlinks).toEqual(entries(["b1"])),
    );

    fakeLeaf.pinned = true;
    rerender();
    await waitFor(() =>
      expect(result.current.backlinks).toEqual(entries(["b1"])),
    );

    setNote("D.md");
    setBacklinks({ "D.md": entries(["d1"]) });
    rerender();
    await waitFor(() =>
      expect(result.current.backlinks).toEqual(entries(["b1"])),
    );
  });

  it("resumes live tracking after unpinning", async () => {
    setNote("A.md");
    setBacklinks({ "A.md": entries(["a1"]) });
    fakeLeaf.pinned = true;
    const { result, rerender } = renderHook(() => useBacklinkPanel(fakeLeaf));
    await waitFor(() =>
      expect(result.current.backlinks).toEqual(entries(["a1"])),
    );

    setNote("Z.md");
    setBacklinks({ "Z.md": entries(["z1"]) });
    fakeLeaf.pinned = false;
    rerender();
    await waitFor(() =>
      expect(result.current.backlinks).toEqual(entries(["z1"])),
    );
  });

  it("does not ensure backlinks while the dock is collapsed", async () => {
    fakeLeaf.visible = false;
    setNote("A.md");
    const { rerender } = renderHook(() => useBacklinkPanel(fakeLeaf));
    expect(ensureMock).not.toHaveBeenCalled();

    fakeLeaf.visible = true;
    rerender();
    await waitFor(() => expect(ensureMock).toHaveBeenCalledWith("A.md"));
  });

  it("starts with unlinked mentions collapsed (lazy accordion)", () => {
    setNote("A.md");
    setBacklinks({ "A.md": entries(["a1"]) });
    const { result } = renderHook(() => useBacklinkPanel(fakeLeaf));
    expect(result.current.unlinkedExpanded).toBe(false);
    expect(useBacklinkMentionsMock).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: false }),
    );
  });
});
