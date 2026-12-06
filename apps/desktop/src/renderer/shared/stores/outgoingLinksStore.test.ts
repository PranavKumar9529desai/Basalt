import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OutgoingLinkEntry } from "../../features/vault/types";
import { useOutgoingLinksStore, type OutgoingLinksChangeBatch } from "./outgoingLinksStore";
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

vi.mock("@workspace/platform", async (importOriginal) => {
  return {
    ...(await importOriginal<typeof import("@workspace/platform")>()),
    queries: mockQueries(),
  };
});

const entry = (rawTarget: string): OutgoingLinkEntry => ({
  rawTarget,
  subpath: "",
  resolvedPath: rawTarget,
  subpathKind: "none",
  display: rawTarget,
  subtext: null,
  targetLine: null,
});

function batch(
  overrides: Partial<OutgoingLinksChangeBatch> = {},
): OutgoingLinksChangeBatch {
  return {
    generation: 1,
    truncated: false,
    needsLinkRefresh: false,
    ...overrides,
  };
}

describe("useOutgoingLinksStore", () => {
  beforeEach(() => {
    useOutgoingLinksStore.getState().reset();
    vi.mocked(hostCall).mockReset();
  });

  it("caches outgoing links per source path", async () => {
    vi.mocked(hostCall).mockResolvedValue([entry("a")]);
    await useOutgoingLinksStore.getState().ensure("source.md");
    await useOutgoingLinksStore.getState().ensure("source.md");
    expect(hostCall).toHaveBeenCalledTimes(1);
    expect(useOutgoingLinksStore.getState().byPath["source.md"]).toEqual([
      entry("a"),
    ]);
  });

  it("coalesces concurrent ensures for the same path", async () => {
    vi.mocked(hostCall).mockResolvedValue([entry("a")]);
    const first = useOutgoingLinksStore.getState().ensure("source.md");
    const second = useOutgoingLinksStore.getState().ensure("source.md");
    await Promise.all([first, second]);
    expect(hostCall).toHaveBeenCalledTimes(1);
  });

  it("drops every cached note on invalidateAll and refetches on demand", async () => {
    vi.mocked(hostCall).mockResolvedValue([entry("a")]);
    await useOutgoingLinksStore.getState().ensure("source.md");
    useOutgoingLinksStore.getState().invalidateAll();
    expect(useOutgoingLinksStore.getState().byPath).toEqual({});
    await useOutgoingLinksStore.getState().ensure("source.md");
    expect(hostCall).toHaveBeenCalledTimes(2);
  });

  it("resets the cache when the generation changes", async () => {
    vi.mocked(hostCall).mockResolvedValue([entry("a")]);
    await useOutgoingLinksStore.getState().ensure("source.md");
    useOutgoingLinksStore
      .getState()
      .apply(batch({ generation: 2, needsLinkRefresh: true }));
    expect(useOutgoingLinksStore.getState().byPath).toEqual({});
  });

  it("invalidates on a link-refresh batch", async () => {
    vi.mocked(hostCall).mockResolvedValue([entry("a")]);
    await useOutgoingLinksStore.getState().ensure("source.md");
    useOutgoingLinksStore
      .getState()
      .apply(batch({ generation: 1, needsLinkRefresh: true }));
    expect(useOutgoingLinksStore.getState().byPath).toEqual({});
  });

  it("bumps the revision on every vault batch", () => {
    const before = useOutgoingLinksStore.getState().revision;
    useOutgoingLinksStore.getState().apply(batch({ generation: 1 }));
    expect(useOutgoingLinksStore.getState().revision).toBe(before + 1);
    useOutgoingLinksStore.getState().apply(batch({ generation: 2 }));
    expect(useOutgoingLinksStore.getState().revision).toBe(before + 2);
  });

  it("caps the cache at 64 notes, dropping the oldest", async () => {
    vi.mocked(hostCall).mockResolvedValue([entry("a")]);
    for (let i = 0; i < 65; i += 1) {
      await useOutgoingLinksStore.getState().ensure(`note-${i}.md`);
    }
    const { byPath, pending, failed } = useOutgoingLinksStore.getState();
    expect(Object.keys(byPath)).toHaveLength(64);
    expect(byPath["note-0.md"]).toBeUndefined();
    expect(byPath["note-64.md"]).toEqual([entry("a")]);
    // Eviction also clears the per-path status maps: neither may retain keys
    // for paths the cache dropped.
    expect(pending["note-0.md"]).toBeUndefined();
    expect(failed["note-0.md"]).toBeUndefined();
    expect(Object.keys(pending)).toHaveLength(64);
  });
});
