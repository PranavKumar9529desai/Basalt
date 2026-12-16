/**
 * `useBacklinkPanel` — pin selection-freeze (ADR-043 §3), visibility gating,
 * and pull-on-visible-view invalidation (ADR-0139).
 *
 * Rows pull from the injected structural `app.metadata`; while the hosting
 * leaf is hidden, vault invalidations perform zero pulls and the reveal
 * performs exactly one.
 */
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BacklinkEntry } from "../../features/vault";

const {
  activeNoteRef,
  backlinksByPath,
  getBacklinksMock,
  useBacklinkMentionsMock,
  eventHandlers,
} = vi.hoisted(() => ({
  activeNoteRef: { current: null as { path: string; name: string } | null },
  backlinksByPath: { current: {} as Record<string, BacklinkEntry[]> },
  getBacklinksMock: vi.fn(
    async (path: string): Promise<BacklinkEntry[]> =>
      backlinksByPath.current[path] ?? [],
  ),
  useBacklinkMentionsMock: vi.fn(),
  eventHandlers: new Map<string, Set<(payload: never) => void>>(),
}));

const fakeEvents = {
  on(topic: string, listener: (payload: never) => void) {
    let set = eventHandlers.get(topic);
    if (!set) {
      set = new Set();
      eventHandlers.set(topic, set);
    }
    set.add(listener);
    return () => {
      set.delete(listener);
    };
  },
  emit(topic: string, payload: unknown) {
    for (const handler of eventHandlers.get(topic) ?? []) {
      handler(payload as never);
    }
  },
};

const fakeApp = {
  endpoints: {
    queries: {
      get_metadata_bundle: ({ path }: { path: string }) =>
        getBacklinksMock(path).then((backlinks) => ({
          ok: true,
          value: { backlinks },
        })),
    },
  },
  events: fakeEvents,
};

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
  backlinksByPath.current = byPath;
}

describe("useBacklinkPanel", () => {
  beforeEach(() => {
    fakeLeaf.pinned = false;
    fakeLeaf.visible = true;
    backlinksByPath.current = {};
    eventHandlers.clear();
    getBacklinksMock.mockClear();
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
    const { result, rerender } = renderHook(() =>
      useBacklinkPanel(fakeLeaf, fakeApp as never),
    );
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
    const { result, rerender } = renderHook(() =>
      useBacklinkPanel(fakeLeaf, fakeApp as never),
    );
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

  it("does not fetch the live note while pinned", async () => {
    setNote("B.md");
    setBacklinks({ "B.md": entries(["b1"]), "D.md": entries(["d1"]) });
    const { result, rerender } = renderHook(() =>
      useBacklinkPanel(fakeLeaf, fakeApp as never),
    );
    await waitFor(() =>
      expect(result.current.backlinks).toEqual(entries(["b1"])),
    );

    fakeLeaf.pinned = true;
    rerender();
    await waitFor(() =>
      expect(result.current.backlinks).toEqual(entries(["b1"])),
    );
    getBacklinksMock.mockClear();

    setNote("D.md");
    rerender();
    await act(async () => {
      await Promise.resolve();
    });

    expect(getBacklinksMock).not.toHaveBeenCalledWith("D.md");
    expect(getBacklinksMock).not.toHaveBeenCalled();
    expect(result.current.backlinks).toEqual(entries(["b1"]));
    expect(result.current.loading).toBe(false);
    expect(result.current.loadError).toBe(false);
  });

  it("resumes live tracking after unpinning", async () => {
    setNote("A.md");
    setBacklinks({ "A.md": entries(["a1"]) });
    fakeLeaf.pinned = true;
    const { result, rerender } = renderHook(() =>
      useBacklinkPanel(fakeLeaf, fakeApp as never),
    );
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

  it("does not pull backlinks while the dock is collapsed", async () => {
    fakeLeaf.visible = false;
    setNote("A.md");
    setBacklinks({ "A.md": entries(["a1"]) });
    const { rerender } = renderHook(() =>
      useBacklinkPanel(fakeLeaf, fakeApp as never),
    );
    expect(getBacklinksMock).not.toHaveBeenCalled();

    fakeLeaf.visible = true;
    rerender();
    await waitFor(() => expect(getBacklinksMock).toHaveBeenCalledWith("A.md"));
  });

  it("performs zero pulls for invalidations while hidden, one on reveal", async () => {
    setNote("A.md");
    setBacklinks({ "A.md": entries(["a1"]) });
    const { result, rerender } = renderHook(() =>
      useBacklinkPanel(fakeLeaf, fakeApp as never),
    );
    await waitFor(() =>
      expect(result.current.backlinks).toEqual(entries(["a1"])),
    );
    const pullsBeforeHide = getBacklinksMock.mock.calls.length;

    fakeLeaf.visible = false;
    rerender();
    act(() => {
      fakeEvents.emit("vault:changed", {
        generation: 1,
        truncated: true,
        needsLinkRefresh: true,
      });
      fakeEvents.emit("vault:indexing-complete", { total: 1, duration_ms: 1 });
    });
    expect(getBacklinksMock.mock.calls.length).toBe(pullsBeforeHide);

    setBacklinks({ "A.md": entries(["a2"]) });
    fakeLeaf.visible = true;
    rerender();
    await waitFor(() =>
      expect(result.current.backlinks).toEqual(entries(["a2"])),
    );
    expect(getBacklinksMock.mock.calls.length).toBe(pullsBeforeHide + 1);
  });

  it("starts with unlinked mentions collapsed (lazy accordion)", () => {
    setNote("A.md");
    setBacklinks({ "A.md": entries(["a1"]) });
    const { result } = renderHook(() =>
      useBacklinkPanel(fakeLeaf, fakeApp as never),
    );
    expect(result.current.unlinkedExpanded).toBe(false);
    expect(useBacklinkMentionsMock).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: false }),
    );
  });
});
