/**
 * `useOutgoingPanel` — visibility gating, pin selection-freeze (ADR-043 §3),
 * the lazy unlinked-mention scan, and the link-up action.
 */
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  OutgoingLinkEntry,
  OutgoingUnlinkedMatch,
} from "../../features/vault";

const {
  activeNoteRef,
  outgoingState,
  ensureMock,
  linkMentionMock,
  controllerRef,
} = vi.hoisted(() => ({
  activeNoteRef: { current: null as { path: string; name: string } | null },
  outgoingState: { byPath: {} as Record<string, OutgoingLinkEntry[]> },
  ensureMock: vi.fn().mockResolvedValue(undefined),
  linkMentionMock: vi.fn().mockResolvedValue(true),
  controllerRef: { current: null as unknown },
}));

vi.mock("@workspace/platform", async (importOriginal) => {
  return {
    ...(await importOriginal<typeof import("@workspace/platform")>()),
    queries: mockQueries(),
  };
});

vi.mock("../stores/outgoingLinksStore", () => ({
  useOutgoingLinksStore: (
    selector: (state: {
      byPath: Record<string, OutgoingLinkEntry[]>;
      pending: Record<string, boolean>;
      failed: Record<string, boolean>;
      ensure: typeof ensureMock;
    }) => unknown,
  ) =>
    selector({
      byPath: outgoingState.byPath,
      pending: {},
      failed: {},
      ensure: ensureMock,
    }),
}));

vi.mock("../actions/workspaceActions", () => ({
  openNote: vi.fn(),
}));

vi.mock("../actions/activeEditor", () => ({
  resolveActiveController: () => controllerRef.current,
}));

import { useOutgoingPanel } from "./useOutgoingPanel";
const { hostCall, mockQueries } = vi.hoisted(() => {
  const hostCall = vi.fn<
    (endpoint: string, args?: unknown) => Promise<unknown>
  >(async () => []);
  return {
    hostCall,
    mockQueries: () =>
      new Proxy(
        {} as Record<string, (...args: unknown[]) => Promise<unknown>>,
        {
          get(_target, endpoint: string) {
            return (...args: unknown[]) =>
              hostCall(endpoint, ...args).then((value) => ({
                ok: true,
                value,
              }));
          },
        },
      ),
  };
});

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
  outgoingState.byPath = byPath;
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
    outgoingState.byPath = {};
    ensureMock.mockClear();
    hostCall.mockReset();
    hostCall.mockResolvedValue([match]);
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
    const { result, rerender } = renderHook(() => useOutgoingPanel(fakeLeaf));
    await waitFor(() => expect(result.current.links).toEqual(links(["a1"])));

    setNote("B.md");
    setOutgoing({ "B.md": links(["b1"]) });
    rerender();
    await waitFor(() => expect(result.current.links).toEqual(links(["b1"])));
  });

  it("freezes on the note active at pin time and stops following", async () => {
    setNote("B.md");
    setOutgoing({ "B.md": links(["b1"]) });
    const { result, rerender } = renderHook(() => useOutgoingPanel(fakeLeaf));
    await waitFor(() => expect(result.current.links).toEqual(links(["b1"])));

    fakeLeaf.pinned = true;
    rerender();
    await waitFor(() => expect(result.current.targetPath).toBe("B.md"));

    setNote("D.md");
    setOutgoing({ "D.md": links(["d1"]) });
    rerender();
    await waitFor(() => expect(result.current.links).toEqual(links(["b1"])));
  });

  it("does not ensure links while the dock is collapsed", async () => {
    fakeLeaf.visible = false;
    setNote("A.md");
    const { rerender } = renderHook(() => useOutgoingPanel(fakeLeaf));
    expect(ensureMock).not.toHaveBeenCalled();

    fakeLeaf.visible = true;
    rerender();
    await waitFor(() => expect(ensureMock).toHaveBeenCalledWith("A.md"));
  });

  it("fetches unlinked mentions only once the accordion is expanded", async () => {
    setNote("A.md");
    setOutgoing({ "A.md": links([]) });
    const { result } = renderHook(() => useOutgoingPanel(fakeLeaf));
    expect(result.current.unlinkedExpanded).toBe(false);
    expect(hostCall).not.toHaveBeenCalled();

    act(() => result.current.toggleUnlinked());
    await waitFor(() =>
      expect(hostCall).toHaveBeenCalledWith("get_outgoing_unlinked_mentions", {
        path: "A.md",
      }),
    );
    await waitFor(() =>
      expect(result.current.unlinkedMentions).toEqual([match]),
    );
  });

  it("links a mention in the active note and drops the row", async () => {
    setNote("A.md");
    setOutgoing({ "A.md": links([]) });
    const { result } = renderHook(() => useOutgoingPanel(fakeLeaf));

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
