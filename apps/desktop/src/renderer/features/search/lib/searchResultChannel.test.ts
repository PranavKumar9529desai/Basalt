import { describe, expect, it } from "vitest";
import { createResultChannel, type StateSetter } from "./searchResultChannel";

interface TestState {
  searchSelectedIndex: number;
  results: string[];
  loading: boolean;
  error: string | null;
}

interface PendingPull {
  resolve(): void;
  reject(): void;
}

function makeChannel(pending: PendingPull[]) {
  let state: TestState = {
    searchSelectedIndex: 0,
    results: [],
    loading: false,
    error: null,
  };
  const set: StateSetter<TestState> = (update) => {
    const patch = typeof update === "function" ? update(state) : update;
    state = { ...state, ...patch };
  };
  const channel = createResultChannel<TestState, string>(
    set,
    () => state,
    {
      fetch: (query) =>
        new Promise<string>((resolve, reject) => {
          pending.push({
            resolve: () => resolve(`${query}-result`),
            reject: () => reject(new Error("stale failure")),
          });
        }),
      onSkip: () => ({ results: [], loading: false, error: null }),
      onStart: () => ({ loading: true, error: null }),
      onSuccess: (payload) => ({ results: [payload], loading: false }),
      onError: (superseded) => ({
        loading: false,
        error: superseded ? null : "failed",
      }),
      label: "test",
    },
  );
  return { channel, getState: () => state };
}

describe("search result channel fencing", () => {
  it("drops a stale success after a newer run starts", async () => {
    const pending: PendingPull[] = [];
    const { channel, getState } = makeChannel(pending);
    const first = channel.run("old");
    const second = channel.run("new");
    pending[1]!.resolve();
    await second;
    expect(getState().results).toEqual(["new-result"]);
    pending[0]!.resolve();
    await first;
    expect(getState().results).toEqual(["new-result"]);
    expect(getState().loading).toBe(false);
  });

  it("drops success and stale rejections after invalidation", async () => {
    const pending: PendingPull[] = [];
    const { channel, getState } = makeChannel(pending);
    const pendingSuccess = channel.run("first");
    channel.invalidate();
    pending[0]!.resolve();
    await pendingSuccess;
    expect(getState()).toMatchObject({
      results: [],
      loading: true,
      error: null,
    });

    const pendingReject = channel.run("second");
    channel.invalidate();
    pending[1]!.reject();
    await pendingReject;
    expect(getState()).toMatchObject({
      results: [],
      error: null,
    });
  });
});
