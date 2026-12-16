/**
 * `useOutgoingPanel` — visibility gating, pin selection-freeze (ADR-043 §3),
 * the lazy unlinked-mention scan, and the link-up action. Rows pull from the
 * injected structural `app.metadata`; invalidations while hidden fetch
 * nothing (ADR-0139).
 */
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  OutgoingLinkEntry,
  OutgoingUnlinkedMatch,
} from "../../features/vault";

const {
  activeNoteRef,
  outgoingByPath,
  getOutgoingLinksMock,
  getOutgoingUnlinkedMock,
  linkMentionMock,
  controllerRef,
  eventHandlers,
} = vi.hoisted(() => ({
  activeNoteRef: { current: null as { path: string; name: string } | null },
  outgoingByPath: { current: {} as Record<string, OutgoingLinkEntry[]> },
  getOutgoingLinksMock: vi.fn(
    async (path: string): Promise<OutgoingLinkEntry[]> =>
      outgoingByPath.current[path] ?? [],
  ),
  getOutgoingUnlinkedMock: vi.fn(
    async (_path: string): Promise<OutgoingUnlinkedMatch[]> => [],
  ),
  linkMentionMock: vi.fn().mockResolvedValue(true),
  controllerRef: { current: null as unknown },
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
      get_outgoing_links: ({ path }: { path: string }) =>
        getOutgoingLinksMock(path).then((value) => ({ ok: true, value })),
      get_outgoing_unlinked_mentions: ({ path }: { path: string }) =>
        getOutgoingUnlinkedMock(path).then((value) => ({ ok: true, value })),
    },
  },
  events: fakeEvents,
};

vi.mock("../actions/workspaceActions", () => ({
  openNote: vi.fn(),
}));

vi.mock("../actions/activeEditor", () => ({
  resolveActiveController: () => controllerRef.current,
}));

import { useOutgoingPanel } from "./useOutgoingPanel";

function links(targets: string[]): OutgoingLinkEntry[] {
  return targets.map((rawTarget) => ({
    rawTarget,
    subpath: "",
    resolvedPath: rawTarget,
    subpathKind: "none" as const,
    display: rawTarget,
    subtext: null,
    targetLine: null,
  }));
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

function setOutgoing(byPath: Record<string, OutgoingLinkEntry[]>) {
  outgoingByPath.current = byPath;
}

const match: OutgoingUnlinkedMatch = {
  line: 2,
  startColumn: 3,
  endColumn: 8,
  excerpt: "… gamma …",
  matchText: "gamma",
  files: ["gamma.md"],
};

describe("useOutgoingPanel", () => {
  beforeEach(() => {
    fakeLeaf.pinned = false;
    fakeLeaf.visible = true;
    outgoingByPath.current = {};
    eventHandlers.clear();
    getOutgoingLinksMock.mockClear();
    getOutgoingUnlinkedMock.mockClear().mockResolvedValue([match]);
    linkMentionMock.mockClear().mockResolvedValue(true);
    controllerRef.current = {
      linkMention: linkMentionMock,
      activeTab: () => ({ path: "A.md" }),
    };
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("tracks the active note live while unpinned", async () => {
    setNote("A.md");
    setOutgoing({ "A.md": links(["a1"]) });
    const { result, rerender } = renderHook(() =>
      useOutgoingPanel(fakeLeaf, fakeApp as never),
    );
    await waitFor(() => expect(result.current.links).toEqual(links(["a1"])));

    setNote("B.md");
    setOutgoing({ "B.md": links(["b1"]) });
    rerender();
    await waitFor(() => expect(result.current.links).toEqual(links(["b1"])));
  });

  it("freezes on the note active at pin time and stops following", async () => {
    setNote("B.md");
    setOutgoing({ "B.md": links(["b1"]) });
    const { result, rerender } = renderHook(() =>
      useOutgoingPanel(fakeLeaf, fakeApp as never),
    );
    await waitFor(() => expect(result.current.links).toEqual(links(["b1"])));

    fakeLeaf.pinned = true;
    rerender();
    await waitFor(() => expect(result.current.targetPath).toBe("B.md"));

    setNote("D.md");
    setOutgoing({ "D.md": links(["d1"]) });
    rerender();
    await waitFor(() => expect(result.current.links).toEqual(links(["b1"])));
  });

  it("does not fetch the live note while pinned", async () => {
    setNote("B.md");
    setOutgoing({ "B.md": links(["b1"]), "D.md": links(["d1"]) });
    const { result, rerender } = renderHook(() =>
      useOutgoingPanel(fakeLeaf, fakeApp as never),
    );
    await waitFor(() => expect(result.current.links).toEqual(links(["b1"])));

    fakeLeaf.pinned = true;
    rerender();
    await waitFor(() => expect(result.current.targetPath).toBe("B.md"));
    getOutgoingLinksMock.mockClear();

    setNote("D.md");
    rerender();
    await act(async () => {
      await Promise.resolve();
    });

    expect(getOutgoingLinksMock).not.toHaveBeenCalledWith("D.md");
    expect(getOutgoingLinksMock).not.toHaveBeenCalled();
    expect(result.current.links).toEqual(links(["b1"]));
    expect(result.current.loading).toBe(false);
    expect(result.current.loadError).toBe(false);
  });

  it("does not pull links while the dock is collapsed", async () => {
    fakeLeaf.visible = false;
    setNote("A.md");
    const { rerender } = renderHook(() =>
      useOutgoingPanel(fakeLeaf, fakeApp as never),
    );
    expect(getOutgoingLinksMock).not.toHaveBeenCalled();

    fakeLeaf.visible = true;
    rerender();
    await waitFor(() =>
      expect(getOutgoingLinksMock).toHaveBeenCalledWith("A.md"),
    );
  });

  it("performs zero pulls for invalidations while hidden, one on reveal", async () => {
    setNote("A.md");
    setOutgoing({ "A.md": links(["a1"]) });
    const { result, rerender } = renderHook(() =>
      useOutgoingPanel(fakeLeaf, fakeApp as never),
    );
    await waitFor(() => expect(result.current.links).toEqual(links(["a1"])));
    const pullsBeforeHide = getOutgoingLinksMock.mock.calls.length;

    fakeLeaf.visible = false;
    rerender();
    act(() => {
      fakeEvents.emit("vault:changed", {
        generation: 1,
        truncated: true,
        needsLinkRefresh: true,
      });
    });
    expect(getOutgoingLinksMock.mock.calls.length).toBe(pullsBeforeHide);

    setOutgoing({ "A.md": links(["a2"]) });
    fakeLeaf.visible = true;
    rerender();
    await waitFor(() => expect(result.current.links).toEqual(links(["a2"])));
    expect(getOutgoingLinksMock.mock.calls.length).toBe(pullsBeforeHide + 1);
  });

  it("fetches unlinked mentions only once the accordion is expanded", async () => {
    setNote("A.md");
    setOutgoing({ "A.md": links([]) });
    const { result } = renderHook(() =>
      useOutgoingPanel(fakeLeaf, fakeApp as never),
    );
    expect(result.current.unlinkedExpanded).toBe(false);
    expect(getOutgoingUnlinkedMock).not.toHaveBeenCalled();

    act(() => result.current.toggleUnlinked());
    await waitFor(() =>
      expect(getOutgoingUnlinkedMock).toHaveBeenCalledWith("A.md"),
    );
    await waitFor(() =>
      expect(result.current.unlinkedMentions).toEqual([match]),
    );
  });

  it("re-scans unlinked mentions after a fresh links pull while expanded", async () => {
    setNote("A.md");
    setOutgoing({ "A.md": links([]) });
    const { result } = renderHook(() =>
      useOutgoingPanel(fakeLeaf, fakeApp as never),
    );

    act(() => result.current.toggleUnlinked());
    await waitFor(() =>
      expect(result.current.unlinkedMentions).toEqual([match]),
    );

    getOutgoingUnlinkedMock.mockResolvedValueOnce([]);
    act(() => {
      fakeEvents.emit("vault:changed", {
        generation: 1,
        truncated: true,
        needsLinkRefresh: true,
      });
    });
    await waitFor(() =>
      expect(getOutgoingUnlinkedMock).toHaveBeenCalledTimes(2),
    );
    await waitFor(() => expect(result.current.unlinkedMentions).toEqual([]));
  });

  it("links a mention in the active note and drops the row", async () => {
    setNote("A.md");
    setOutgoing({ "A.md": links([]) });
    const { result } = renderHook(() =>
      useOutgoingPanel(fakeLeaf, fakeApp as never),
    );

    act(() => result.current.toggleUnlinked());
    await waitFor(() =>
      expect(result.current.unlinkedMentions).toEqual([match]),
    );

    let linked = false;
    await act(async () => {
      linked = await result.current.onLinkMatch(match, "gamma.md");
    });
    expect(linked).toBe(true);
    // The mention lives in the active note; the destination is the file.
    expect(linkMentionMock).toHaveBeenCalledWith(
      "A.md",
      2,
      "gamma",
      "gamma",
      3,
      8,
    );
    expect(result.current.unlinkedMentions).toEqual([]);
  });
});
