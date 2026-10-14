/**
 * Backlinks dock view — pin selection-freeze tests (ADR-043 §3).
 * Verifies the panel stops following the active note while pinned and
 * resumes live tracking after unpinning.
 */
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BacklinkEntry, BacklinkMention } from "../../features/vault";
import { DockTabContextProvider } from "../../features/tabs";
import type { DockTabContextValue } from "../../features/tabs";
import { BacklinksView as BacklinksViewComponent } from "./Backlinks";
import { useAppContext, useBacklinkMentions } from "../../shared";

const { BacklinksView, useBacklinkMentionsMock } = vi.hoisted(() => ({
  BacklinksView: vi.fn(() => null),
  useBacklinkMentionsMock: vi.fn(),
}));

vi.mock("../../shared", () => ({
  useAppContext: vi.fn(),
  useBacklinkMentions: useBacklinkMentionsMock,
}));

vi.mock("../../features/vault", () => ({
  BacklinksView,
}));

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

describe("Backlinks pin freeze", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  function mockApp(
    note: string | null,
    backlinks: BacklinkEntry[],
    treeNodes: unknown[] = [],
  ) {
    const openNote = vi.fn();
    vi.mocked(useAppContext).mockReturnValue({
      activeNote: note ? { path: note } : null,
      activeNoteBacklinks: backlinks,
      openNote,
      treeNodes,
    } as never);
    vi.mocked(useBacklinkMentions).mockReturnValue({
      unlinkedMentions: [],
      onLinkMention: vi.fn().mockResolvedValue(false),
    });
  }

  function lastProps(): {
    backlinks: BacklinkEntry[];
    unlinkedMentions: BacklinkEntry[];
    onLinkMention: (path: string, mention: BacklinkMention) => Promise<boolean>;
  } {
    const calls = BacklinksView.mock.calls;
    const args = (calls[calls.length - 1] ?? []) as unknown as [
      {
        backlinks: BacklinkEntry[];
        unlinkedMentions: BacklinkEntry[];
        onLinkMention: (
          path: string,
          mention: BacklinkMention,
        ) => Promise<boolean>;
      },
    ];
    return args[0];
  }

  function lastBacklinks(): BacklinkEntry[] {
    return lastProps().backlinks;
  }
  it("tracks the active note live while unpinned", () => {
    mockApp("/vault/A.md", entries(["a1", "a2"]));
    const { rerender } = render(
      <DockTabContextProvider value={tabContext(false)}>
        <BacklinksViewComponent />
      </DockTabContextProvider>,
    );

    mockApp("/vault/B.md", entries(["b1"]));
    rerender(
      <DockTabContextProvider value={tabContext(false)}>
        <BacklinksViewComponent />
      </DockTabContextProvider>,
    );

    expect(lastBacklinks()).toEqual(entries(["b1"]));
  });

  it("freezes on the note active at pin time and stops following", async () => {
    mockApp("/vault/A.md", entries(["a1"]));
    const { rerender } = render(
      <DockTabContextProvider value={tabContext(false)}>
        <BacklinksViewComponent />
      </DockTabContextProvider>,
    );

    mockApp("/vault/B.md", entries(["b1"]));
    rerender(
      <DockTabContextProvider value={tabContext(false)}>
        <BacklinksViewComponent />
      </DockTabContextProvider>,
    );

    // Pin while still on B: freeze must capture B's backlinks.
    rerender(
      <DockTabContextProvider value={tabContext(true)}>
        <BacklinksViewComponent />
      </DockTabContextProvider>,
    );
    await waitFor(() => {
      expect(lastBacklinks()).toEqual(entries(["b1"]));
    });

    // Active note moves again — panel still shows B's backlinks.
    mockApp("/vault/D.md", entries(["d1"]));
    rerender(
      <DockTabContextProvider value={tabContext(true)}>
        <BacklinksViewComponent />
      </DockTabContextProvider>,
    );
    await waitFor(() => {
      expect(lastBacklinks()).toEqual(entries(["b1"]));
    });
  });

  it("resumes live tracking after unpinning", async () => {
    mockApp("/vault/A.md", entries(["a1"]));
    const { rerender } = render(
      <DockTabContextProvider value={tabContext(true)}>
        <BacklinksViewComponent />
      </DockTabContextProvider>,
    );
    await waitFor(() => {
      expect(lastBacklinks()).toEqual(entries(["a1"]));
    });

    mockApp("/vault/Z.md", entries(["z1"]));
    rerender(
      <DockTabContextProvider value={tabContext(false)}>
        <BacklinksViewComponent />
      </DockTabContextProvider>,
    );
    await waitFor(() => {
      expect(lastBacklinks()).toEqual(entries(["z1"]));
    });
  });

  it("uses the pinned note for unlinked mention lookup", async () => {
    mockApp("/vault/A.md", entries(["a1"]));
    const { rerender } = render(
      <DockTabContextProvider value={tabContext(false)}>
        <BacklinksViewComponent />
      </DockTabContextProvider>,
    );

    mockApp("/vault/B.md", entries(["b1"]));
    rerender(
      <DockTabContextProvider value={tabContext(true)}>
        <BacklinksViewComponent />
      </DockTabContextProvider>,
    );
    await waitFor(() => {
      expect(useBacklinkMentions).toHaveBeenLastCalledWith(
        expect.objectContaining({ targetPath: "/vault/B.md" }),
      );
    });

    mockApp("/vault/D.md", entries(["d1"]));
    rerender(
      <DockTabContextProvider value={tabContext(true)}>
        <BacklinksViewComponent />
      </DockTabContextProvider>,
    );
    expect(useBacklinkMentions).toHaveBeenLastCalledWith(
      expect.objectContaining({ targetPath: "/vault/B.md" }),
    );
  });
});
