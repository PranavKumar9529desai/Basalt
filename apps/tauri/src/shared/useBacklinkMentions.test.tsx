import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { invoke } from "@tauri-apps/api/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BacklinkEntry } from "../features/vault";
import { useBacklinkMentions } from "./useBacklinkMentions";
import { resolveActiveController } from "./activeEditor";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("./activeEditor", () => ({ resolveActiveController: vi.fn() }));

const mention: BacklinkEntry["mentions"][number] = {
  line: 3,
  excerpt: "Target in context",
  matchText: "Target",
};
const source = {
  path: "/vault/Source.md",
  name: "Source.md",
  mentions: [mention],
};
const targetPath = "/vault/Target.md";

describe("useBacklinkMentions", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("loads mentions and converts them using the target's relative path", async () => {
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
            relPath: "folder/Target.md",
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
    expect(linkMention).toHaveBeenCalledWith(
      source.path,
      mention.line,
      mention.matchText,
      "folder/Target",
    );
    expect(openNote).toHaveBeenCalledWith(source.path, mention.line);
    expect(result.current.unlinkedMentions).toEqual([]);
  });
});
