import { act, cleanup, renderHook, waitFor } from "@testing-library/react";

import { afterEach, describe, expect, it, vi } from "vitest";
import type { BacklinkEntry } from "../../features/vault";
import { useBacklinkMentions } from "./useBacklinkMentions";
import { resolveActiveController } from "../actions/activeEditor";
import type { PanelAppLike } from "./useLinkPanel";

vi.mock("../actions/activeEditor", () => ({
  resolveActiveController: vi.fn(),
}));

const mention: BacklinkEntry["mentions"][number] = {
  line: 3,
  excerpt: "Target in context",
  matchText: "Target",
};
const source = {
  path: "Source.md",
  name: "Source.md",
  mentions: [mention],
};
const targetPath = "folder/Target.md";

function fakeApp(
  getUnlinkedMentions: (path: string) => Promise<BacklinkEntry[]>,
): PanelAppLike {
  return {
    endpoints: {
      queries: {
        get_unlinked_mentions: ({ path }: { path: string }) =>
          getUnlinkedMentions(path).then((value: BacklinkEntry[]) => ({
            ok: true,
            value,
          })),
      },
    },
    events: { on: () => () => {} },
  } as unknown as PanelAppLike;
}

describe("useBacklinkMentions", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("loads mentions and removes a linked row after conversion succeeds", async () => {
    const getUnlinkedMentions = vi.fn().mockResolvedValue([source]);
    const linkMention = vi.fn().mockResolvedValue(true);
    vi.mocked(resolveActiveController).mockReturnValue({
      activeTab: () => ({ path: targetPath }),
      linkMention,
    } as never);
    const openNote = vi.fn();
    const app = fakeApp(getUnlinkedMentions);
    const { result } = renderHook(() =>
      useBacklinkMentions({
        targetPath,
        treeNodes: [
          {
            kind: "file",
            path: targetPath,
          },
        ] as never,
        openNote,
        app,
      }),
    );

    await waitFor(() => {
      expect(result.current.unlinkedMentions).toEqual([source]);
    });

    let linked = false;
    await act(async () => {
      linked = await result.current.onLinkMention(source.path, mention);
    });
    expect(linked).toBe(true);
    expect(openNote).toHaveBeenCalledWith(source.path, mention.line);
    expect(result.current.unlinkedMentions).toEqual([]);
  });

  it("re-scans mentions when the backlinks revision bumps", async () => {
    const freshSource = {
      path: "Fresh.md",
      name: "Fresh.md",
      mentions: [mention],
    };
    const getUnlinkedMentions = vi
      .fn()
      .mockResolvedValueOnce([source])
      .mockResolvedValueOnce([freshSource]);
    const app = fakeApp(getUnlinkedMentions);
    const { result, rerender } = renderHook(
      ({ revision }: { revision: number }) =>
        useBacklinkMentions({
          targetPath,
          treeNodes: [],
          openNote: vi.fn(),
          app,
          revision,
        }),
      { initialProps: { revision: 0 } },
    );

    await waitFor(() => {
      expect(result.current.unlinkedMentions).toEqual([source]);
    });

    rerender({ revision: 1 });

    await waitFor(() => {
      expect(result.current.unlinkedMentions).toEqual([freshSource]);
    });
    expect(getUnlinkedMentions).toHaveBeenCalledTimes(2);
  });

  it("drops an out-of-order mention response instead of overwriting the fresher one", async () => {
    const freshSource = {
      path: "Fresh.md",
      name: "Fresh.md",
      mentions: [mention],
    };
    const first = Promise.withResolvers<BacklinkEntry[]>();
    const second = Promise.withResolvers<BacklinkEntry[]>();
    const getUnlinkedMentions = vi
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const app = fakeApp(getUnlinkedMentions);
    const { result, rerender } = renderHook(
      ({ revision }: { revision: number }) =>
        useBacklinkMentions({
          targetPath,
          treeNodes: [],
          openNote: vi.fn(),
          app,
          revision,
        }),
      { initialProps: { revision: 0 } },
    );

    rerender({ revision: 1 });
    await act(async () => {
      second.resolve([freshSource]);
      await second.promise;
    });
    expect(result.current.unlinkedMentions).toEqual([freshSource]);

    await act(async () => {
      first.resolve([source]);
      await first.promise;
    });
    expect(result.current.unlinkedMentions).toEqual([freshSource]);
  });

  it("clears mentions when a rescan fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const getUnlinkedMentions = vi
      .fn()
      .mockResolvedValueOnce([source])
      .mockRejectedValueOnce(new Error("boom"));
    const app = fakeApp(getUnlinkedMentions);
    const { result, rerender } = renderHook(
      ({ revision }: { revision: number }) =>
        useBacklinkMentions({
          targetPath,
          treeNodes: [],
          openNote: vi.fn(),
          app,
          revision,
        }),
      { initialProps: { revision: 0 } },
    );

    await waitFor(() => {
      expect(result.current.unlinkedMentions).toEqual([source]);
    });
    rerender({ revision: 1 });
    await waitFor(() => {
      expect(result.current.unlinkedMentions).toEqual([]);
    });
    errorSpy.mockRestore();
  });

  it("skips mentions for synthetic view tabs", () => {
    const getUnlinkedMentions = vi.fn().mockResolvedValue([]);
    renderHook(() =>
      useBacklinkMentions({
        targetPath: "view://graph",
        treeNodes: [],
        openNote: vi.fn(),
        app: fakeApp(getUnlinkedMentions),
      }),
    );

    expect(getUnlinkedMentions).not.toHaveBeenCalled();
  });
});
