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
import type { DockTabContextValue } from "../../features/tabs";

const {
  activeNoteRef,
  dockTabRef,
  dockState,
  outgoingState,
  ensureMock,
  linkMentionMock,
  controllerRef,
} = vi.hoisted(() => ({
  activeNoteRef: { current: null as { path: string; name: string } | null },
  dockTabRef: { current: null as DockTabContextValue | null },
  dockState: { collapsed: false, activeTabId: "dock-right:outgoing-links" },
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

vi.mock("../../features/outgoing-links", () => ({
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

function tabContext(pinned: boolean): DockTabContextValue {
  return {
    side: "right",
    groupId: "dock-right",
    tabId: "dock-right:outgoing-links",
    viewType: "outgoing-links",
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
    dockTabRef.current = tabContext(false);
    dockState.collapsed = false;
    dockState.activeTabId = "dock-right:outgoing-links";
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
    const { result, rerender } = renderHook(() => useOutgoingPanel());
    await waitFor(() => expect(result.current.links).toEqual(links(["a1"])));

    setNote("B.md");
    setOutgoing({ "B.md": links(["b1"]) });
    rerender();
    await waitFor(() => expect(result.current.links).toEqual(links(["b1"])));
  });

  it("freezes on the note active at pin time and stops following", async () => {
    setNote("B.md");
    setOutgoing({ "B.md": links(["b1"]) });
    const { result, rerender } = renderHook(() => useOutgoingPanel());
    await waitFor(() => expect(result.current.links).toEqual(links(["b1"])));

    dockTabRef.current = tabContext(true);
    rerender();
    await waitFor(() => expect(result.current.targetPath).toBe("B.md"));

    setNote("D.md");
    setOutgoing({ "D.md": links(["d1"]) });
    rerender();
    await waitFor(() => expect(result.current.links).toEqual(links(["b1"])));
  });

  it("does not ensure links while the dock is collapsed", async () => {
    dockState.collapsed = true;
    setNote("A.md");
    const { rerender } = renderHook(() => useOutgoingPanel());
    expect(ensureMock).not.toHaveBeenCalled();

    dockState.collapsed = false;
    rerender();
    await waitFor(() => expect(ensureMock).toHaveBeenCalledWith("A.md"));
  });

  it("fetches unlinked mentions only once the accordion is expanded", async () => {
    setNote("A.md");
    setOutgoing({ "A.md": links([]) });
    const { result } = renderHook(() => useOutgoingPanel());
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
    const { result } = renderHook(() => useOutgoingPanel());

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
