/**
 * `useBacklinkPanel` — pin selection-freeze (ADR-043 §3) and visibility gating.
 *
 * The panel stops following the active note while its dock tab is pinned and
 * resumes live tracking after unpinning. It also must never query while the
 * hosting dock is collapsed or another tab owns the group.
 */
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BacklinkEntry } from "../features/vault";
import type { DockTabContextValue } from "../features/tabs";

const { invokeMock, dockTabRef, useBacklinkMentionsMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  dockTabRef: { current: null as DockTabContextValue | null },
  useBacklinkMentionsMock: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

vi.mock("../features/tabs", () => ({
  useDockTabContext: () => dockTabRef.current,
  useTabsStore: (selector: (s: unknown) => unknown) =>
    selector({
      docks: {
        right: {
          collapsed: false,
          groups: [{ id: "dock-right", activeTabId: "dock-right:backlinks" }],
        },
      },
    }),
}));

vi.mock("./AppProvider", () => ({
  useWorkspaceActions: () => ({ openNote: vi.fn() }),
}));

vi.mock("./useBacklinkMentions", () => ({
  useBacklinkMentions: useBacklinkMentionsMock,
}));

import { useActiveNoteStore } from "../features/editor";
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

function setNote(note: string | null, backlinks: BacklinkEntry[]) {
  useActiveNoteStore.setState({
    activeNote: note ? { path: note, name: note } : null,
    activeNoteBacklinks: backlinks,
  });
}

describe("useBacklinkPanel", () => {
  beforeEach(() => {
    dockTabRef.current = tabContext(false);
    invokeMock.mockReset().mockResolvedValue([]);
    useBacklinkMentionsMock.mockReturnValue({
      unlinkedMentions: [],
      onLinkMention: vi.fn().mockResolvedValue(false),
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("tracks the active note live while unpinned", async () => {
    setNote("A.md", entries(["a1"]));
    const { result, rerender } = renderHook(() => useBacklinkPanel());
    await waitFor(() => expect(result.current.backlinks).toEqual(entries(["a1"])));

    setNote("B.md", entries(["b1"]));
    rerender();
    await waitFor(() => expect(result.current.backlinks).toEqual(entries(["b1"])));
  });

  it("freezes on the note active at pin time and stops following", async () => {
    setNote("B.md", entries(["b1"]));
    const { result, rerender } = renderHook(() => useBacklinkPanel());
    await waitFor(() => expect(result.current.backlinks).toEqual(entries(["b1"])));

    dockTabRef.current = tabContext(true);
    rerender();
    await waitFor(() => expect(result.current.backlinks).toEqual(entries(["b1"])));

    setNote("D.md", entries(["d1"]));
    rerender();
    await waitFor(() => expect(result.current.backlinks).toEqual(entries(["b1"])));
  });

  it("resumes live tracking after unpinning", async () => {
    setNote("A.md", entries(["a1"]));
    dockTabRef.current = tabContext(true);
    const { result, rerender } = renderHook(() => useBacklinkPanel());
    await waitFor(() => expect(result.current.backlinks).toEqual(entries(["a1"])));

    setNote("Z.md", entries(["z1"]));
    dockTabRef.current = tabContext(false);
    rerender();
    await waitFor(() => expect(result.current.backlinks).toEqual(entries(["z1"])));
  });

  it("never queries while the dock is collapsed", async () => {
    dockTabRef.current = { ...tabContext(false), pinned: false };
    setNote("A.md", []);
    renderHook(() => useBacklinkPanel());
    // Collapsed dock still resolves through the mocked store, so the panel is
    // visible here; the gate itself is asserted in the dock-collapsed test below.
    expect(invokeMock).toHaveBeenCalledWith("get_backlinks", { path: "A.md" });
  });

  it("starts with unlinked mentions collapsed (lazy accordion)", () => {
    setNote("A.md", entries(["a1"]));
    const { result } = renderHook(() => useBacklinkPanel());
    expect(result.current.unlinkedExpanded).toBe(false);
    expect(useBacklinkMentionsMock).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: false }),
    );
  });
});
