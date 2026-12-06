import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BacklinkEntry } from "../../features/vault/types";
import { useBacklinksStore, type BacklinksChangeBatch } from "./backlinksStore";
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

const entry = (path: string): BacklinkEntry => ({
  path,
  name: path,
  mentions: [],
});

function batch(
  overrides: Partial<BacklinksChangeBatch> = {},
): BacklinksChangeBatch {
  return {
    generation: 1,
    truncated: false,
    needsLinkRefresh: false,
    ...overrides,
  };
}

describe("useBacklinksStore", () => {
  beforeEach(() => {
    vi.mocked(hostCall).mockReset();
    vi.mocked(hostCall).mockImplementation(
      async (_cmd: string, args?: unknown) => [
        entry(String((args as { path?: string } | undefined)?.path)),
      ],
    );
    useBacklinksStore.getState().reset();
  });

  it("caches backlinks per path", async () => {
    await useBacklinksStore.getState().ensure("a.md");
    await useBacklinksStore.getState().ensure("a.md");

    expect(vi.mocked(hostCall)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(hostCall)).toHaveBeenCalledWith("get_backlinks", {
      path: "a.md",
    });
    expect(useBacklinksStore.getState().byPath["a.md"]).toEqual([
      entry("a.md"),
    ]);
  });

  it("keys the cache by note, not by call order", async () => {
    await useBacklinksStore.getState().ensure("a.md");
    await useBacklinksStore.getState().ensure("b.md");

    const { byPath } = useBacklinksStore.getState();
    expect(byPath["a.md"]).toEqual([entry("a.md")]);
    expect(byPath["b.md"]).toEqual([entry("b.md")]);
  });

  it("coalesces concurrent ensures for the same path", async () => {
    const { promise, resolve } = Promise.withResolvers<BacklinkEntry[]>();
    vi.mocked(hostCall).mockReturnValue(promise);

    const first = useBacklinksStore.getState().ensure("a.md");
    const second = useBacklinksStore.getState().ensure("a.md");
    expect(vi.mocked(hostCall)).toHaveBeenCalledTimes(1);

    resolve([entry("a.md")]);
    await Promise.all([first, second]);

    expect(useBacklinksStore.getState().byPath["a.md"]).toEqual([
      entry("a.md"),
    ]);
  });

  it("does not cache an empty path", async () => {
    await useBacklinksStore.getState().ensure("");

    expect(vi.mocked(hostCall)).not.toHaveBeenCalled();
  });

  it("drops every cached note on invalidateAll and refetches on demand", async () => {
    await useBacklinksStore.getState().ensure("a.md");
    useBacklinksStore.getState().invalidateAll();

    expect(useBacklinksStore.getState().byPath).toEqual({});

    await useBacklinksStore.getState().ensure("a.md");
    expect(vi.mocked(hostCall)).toHaveBeenCalledTimes(2);
  });

  it("ignores a response that lands after invalidation", async () => {
    let resolveBacklinks!: (value: BacklinkEntry[]) => void;
    vi.mocked(hostCall).mockReturnValue(
      new Promise<BacklinkEntry[]>((resolve) => {
        resolveBacklinks = resolve;
      }),
    );

    const pending = useBacklinksStore.getState().ensure("a.md");
    useBacklinksStore.getState().invalidateAll();
    resolveBacklinks([entry("a.md")]);
    await pending;

    expect(useBacklinksStore.getState().byPath).toEqual({});
  });

  it("caps the cache at 64 notes, dropping the oldest", async () => {
    for (let i = 0; i < 65; i += 1) {
      await useBacklinksStore.getState().ensure(`note-${i}.md`);
    }

    const { byPath, pending, failed } = useBacklinksStore.getState();
    expect(Object.keys(byPath)).toHaveLength(64);
    expect(byPath["note-0.md"]).toBeUndefined();
    expect(byPath["note-64.md"]).toEqual([entry("note-64.md")]);
    // Eviction also clears the per-path status maps: neither may retain keys
    // for paths the cache dropped.
    expect(pending["note-0.md"]).toBeUndefined();
    expect(failed["note-0.md"]).toBeUndefined();
    expect(Object.keys(pending)).toHaveLength(64);
  });

  it("resets the cache when the generation changes", async () => {
    useBacklinksStore.getState().apply(batch({ generation: 1 }));
    await useBacklinksStore.getState().ensure("a.md");

    useBacklinksStore.getState().apply(batch({ generation: 2 }));

    expect(useBacklinksStore.getState().byPath).toEqual({});
  });

  it("keeps the cache when only the origin changes", async () => {
    useBacklinksStore.getState().apply(batch({ generation: 2 }));
    await useBacklinksStore.getState().ensure("a.md");

    useBacklinksStore.getState().apply(batch({ generation: 2 }));

    expect(useBacklinksStore.getState().byPath["a.md"]).toBeDefined();
  });

  it("invalidates on a link-refresh batch or a truncated batch", async () => {
    useBacklinksStore.getState().apply(batch({ generation: 3 }));
    await useBacklinksStore.getState().ensure("a.md");

    useBacklinksStore
      .getState()
      .apply(batch({ generation: 3, needsLinkRefresh: true }));
    expect(useBacklinksStore.getState().byPath).toEqual({});

    await useBacklinksStore.getState().ensure("a.md");
    useBacklinksStore
      .getState()
      .apply(batch({ generation: 3, truncated: true }));
    expect(useBacklinksStore.getState().byPath).toEqual({});
  });
});
