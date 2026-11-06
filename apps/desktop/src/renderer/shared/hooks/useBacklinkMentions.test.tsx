import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { invoke } from "@workspace/platform";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BacklinkEntry } from "../../features/vault";
import { useBacklinkMentions } from "./useBacklinkMentions";
import { resolveActiveController } from "../actions/activeEditor";

vi.mock("@workspace/platform", () => ({ invoke: vi.fn() }));
vi.mock("../actions/activeEditor", () => ({ resolveActiveController: vi.fn() }));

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

describe("useBacklinkMentions", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("loads mentions and removes a linked row after conversion succeeds", async () => {
    vi.mocked(invoke).mockResolvedValue([source] as never);
    const linkMention = vi.fn().mockResolvedValue(true);
    vi.mocked(resolveActiveController).mockReturnValue({
      activeTab: () => ({ path: targetPath }),
      linkMention,
    } as never);
    const openNote = vi.fn();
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

  it("skips mentions for synthetic view tabs", () => {
    renderHook(() =>
      useBacklinkMentions({
        targetPath: "view://graph",
        treeNodes: [],
        openNote: vi.fn(),
      }),
    );

    expect(invoke).not.toHaveBeenCalled();
  });
});
