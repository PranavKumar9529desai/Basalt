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
import type { DockTabContextValue } from "../../features/tabs";

const {
  activeNoteRef,
  dockTabRef,
  dockState,
  backlinksState,
  ensureMock,
  useBacklinkMentionsMock,
} = vi.hoisted(() => ({
  activeNoteRef: { current: null as { path: string; name: string } | null },
  dockTabRef: { current: null as DockTabContextValue | null },
  dockState: { collapsed: false, activeTabId: "dock-right:backlinks" },
  backlinksState: { byPath: {} as Record<string, BacklinkEntry[]> },
  ensureMock: vi.fn().mockResolvedValue(undefined),
  useBacklinkMentionsMock: vi.fn(),
}));

vi.mock("../../features/backlinks", () => ({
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

vi.mock("../../features/tabs", () => ({
  useDockTabContext: () => dockTabRef.current,
  useTabsStore: (selector: (s: unknown) => unknown) =>
    selector({
      docks: {
        right: {
          collapsed: dockState.collapsed,
          groups: [{ id: "dock-right", activeTabId: dockState.activeTabId }],
        },
      },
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

function tabContext(pinned: boolean): DockTabContextValue {
  return {
    side: "right",
    groupId: "dock-right",
    tabId: "dock-right:backlinks",
    viewType: "backlinks",
    pinned,
    setPinned: vi.fn(),
  };
}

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
    dockTabRef.current = tabContext(false);
    dockState.collapsed = false;
    dockState.activeTabId = "dock-right:backlinks";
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
    const { result, rerender } = renderHook(() => useBacklinkPanel());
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
    const { result, rerender } = renderHook(() => useBacklinkPanel());
    await waitFor(() =>
      expect(result.current.backlinks).toEqual(entries(["b1"])),
    );

    dockTabRef.current = tabContext(true);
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
    dockTabRef.current = tabContext(true);
    const { result, rerender } = renderHook(() => useBacklinkPanel());
    await waitFor(() =>
      expect(result.current.backlinks).toEqual(entries(["a1"])),
    );

    setNote("Z.md");
    setBacklinks({ "Z.md": entries(["z1"]) });
    dockTabRef.current = tabContext(false);
    rerender();
    await waitFor(() =>
      expect(result.current.backlinks).toEqual(entries(["z1"])),
    );
  });

  it("does not ensure backlinks while the dock is collapsed", async () => {
    dockState.collapsed = true;
    setNote("A.md");
    const { rerender } = renderHook(() => useBacklinkPanel());
    expect(ensureMock).not.toHaveBeenCalled();

    dockState.collapsed = false;
    rerender();
    await waitFor(() => expect(ensureMock).toHaveBeenCalledWith("A.md"));
  });

  it("starts with unlinked mentions collapsed (lazy accordion)", () => {
    setNote("A.md");
    setBacklinks({ "A.md": entries(["a1"]) });
    const { result } = renderHook(() => useBacklinkPanel());
    expect(result.current.unlinkedExpanded).toBe(false);
    expect(useBacklinkMentionsMock).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: false }),
    );
  });
});
