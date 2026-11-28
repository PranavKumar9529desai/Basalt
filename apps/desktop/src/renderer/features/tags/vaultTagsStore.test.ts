import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TagEntry } from "./types";
import { useVaultTagsStore, type VaultTagsChangeBatch } from "./vaultTagsStore";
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

const tag = (tag: string, count: number): TagEntry => ({
  tag,
  count,
  recursive: count,
});

function batch(
  overrides: Partial<VaultTagsChangeBatch> = {},
): VaultTagsChangeBatch {
  return {
    generation: 1,
    truncated: false,
    needsLinkRefresh: false,
    ...overrides,
  };
}

async function flush(): Promise<void> {
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
}

describe("useVaultTagsStore", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(hostCall).mockReset();
    vi.mocked(hostCall).mockResolvedValue([]);
    useVaultTagsStore.getState().reset();
  });

  afterEach(() => {
    useVaultTagsStore.getState().reset();
    vi.useRealTimers();
  });

  it("loads counts from get_tag_counts", async () => {
    vi.mocked(hostCall).mockResolvedValue([tag("ideas", 2)]);

    await useVaultTagsStore.getState().load();

    expect(vi.mocked(hostCall)).toHaveBeenCalledWith("get_tag_counts");
    expect(useVaultTagsStore.getState().counts).toEqual([tag("ideas", 2)]);
    expect(useVaultTagsStore.getState().loading).toBe(false);
  });

  it("runs one trailing read for callers that arrive mid-flight", async () => {
    vi.mocked(hostCall).mockResolvedValue([]);
    const { load } = useVaultTagsStore.getState();

    await Promise.all([load(), load(), load()]);

    // One in-flight read plus one trailing reload for the queued callers.
    expect(vi.mocked(hostCall)).toHaveBeenCalledTimes(2);
  });

  it("ignores a batch that cannot affect tags", async () => {
    await useVaultTagsStore.getState().load();

    useVaultTagsStore.getState().apply(batch());
    await vi.advanceTimersByTimeAsync(500);

    expect(vi.mocked(hostCall)).toHaveBeenCalledTimes(1);
    expect(useVaultTagsStore.getState().stale).toBe(false);
  });

  it("marks stale and debounces exactly one reload on the link flag", async () => {
    vi.mocked(hostCall).mockResolvedValue([tag("ideas", 1)]);
    await useVaultTagsStore.getState().load();

    useVaultTagsStore.getState().apply(batch({ needsLinkRefresh: true }));
    expect(useVaultTagsStore.getState().stale).toBe(true);

    await vi.advanceTimersByTimeAsync(99);
    expect(vi.mocked(hostCall)).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    await flush();

    expect(vi.mocked(hostCall)).toHaveBeenCalledTimes(2);
    expect(useVaultTagsStore.getState().stale).toBe(false);
  });

  it("coalesces a burst of link batches into one reload", async () => {
    await useVaultTagsStore.getState().load();

    useVaultTagsStore.getState().apply(batch({ needsLinkRefresh: true }));
    useVaultTagsStore.getState().apply(batch({ needsLinkRefresh: true }));
    useVaultTagsStore.getState().apply(batch({ truncated: true }));
    await vi.advanceTimersByTimeAsync(100);
    await flush();

    expect(vi.mocked(hostCall)).toHaveBeenCalledTimes(2);
  });

  it("treats a truncated batch like the link flag", async () => {
    await useVaultTagsStore.getState().load();

    useVaultTagsStore.getState().apply(batch({ truncated: true }));
    expect(useVaultTagsStore.getState().stale).toBe(true);

    await vi.advanceTimersByTimeAsync(100);
    await flush();

    expect(vi.mocked(hostCall)).toHaveBeenCalledTimes(2);
  });

  it("resets and reloads when the vault generation changes", async () => {
    await useVaultTagsStore.getState().load();
    useVaultTagsStore.getState().apply(batch({ generation: 1 }));
    expect(vi.mocked(hostCall)).toHaveBeenCalledTimes(1);

    vi.mocked(hostCall).mockResolvedValue([tag("fresh", 1)]);
    useVaultTagsStore.getState().apply(batch({ generation: 2 }));
    await flush();

    expect(vi.mocked(hostCall)).toHaveBeenCalledTimes(2);
    expect(useVaultTagsStore.getState().counts).toEqual([tag("fresh", 1)]);
    expect(useVaultTagsStore.getState().stale).toBe(false);
  });

  it("reset clears counts and forgets the generation", async () => {
    await useVaultTagsStore.getState().load();
    useVaultTagsStore.getState().apply(batch({ generation: 1 }));
    useVaultTagsStore.setState({ stale: true });

    useVaultTagsStore.getState().reset();

    expect(useVaultTagsStore.getState().counts).toBeNull();
    expect(useVaultTagsStore.getState().loading).toBe(false);
    expect(useVaultTagsStore.getState().stale).toBe(false);

    // A batch after reset is a first batch again: no reset/reload, just the
    // normal debounced refresh.
    useVaultTagsStore
      .getState()
      .apply(batch({ generation: 7, needsLinkRefresh: true }));
    await flush();
    expect(vi.mocked(hostCall)).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(100);
    await flush();
    expect(vi.mocked(hostCall)).toHaveBeenCalledTimes(2);
  });

  it("does not publish a read that was in flight when reset landed", async () => {
    const { promise, resolve } = Promise.withResolvers<TagEntry[]>();
    vi.mocked(hostCall).mockReturnValue(promise);

    const load = useVaultTagsStore.getState().load();
    useVaultTagsStore.getState().reset();
    resolve([tag("stale", 9)]);
    await load;

    expect(useVaultTagsStore.getState().counts).toBeNull();
    expect(useVaultTagsStore.getState().loading).toBe(false);
  });
});
