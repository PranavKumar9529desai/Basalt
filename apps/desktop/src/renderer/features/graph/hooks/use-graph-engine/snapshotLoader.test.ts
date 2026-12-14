import { describe, expect, it, vi } from "vitest";
import type { SendOutcome } from "@workspace/platform";
import {
  createGraphSnapshotLoader,
  type GraphSnapshotFailure,
} from "./snapshotLoader";

type Outcome = SendOutcome<Uint8Array>;

const staleOutcome: Outcome = {
  ok: false,
  error: {
    code: "stale_generation",
    endpoint: "get_graph",
    message: "stale generation",
    expected: 1,
    received: 2,
  },
};

const coreRestartedOutcome: Outcome = {
  ok: false,
  error: {
    code: "core_restarted",
    endpoint: "get_graph",
    message: "core restarted",
  },
};

const requestFailedOutcome: Outcome = {
  ok: false,
  error: {
    code: "request_failed",
    endpoint: "get_graph",
    message: "core exploded",
  },
};

function thrownCoreRestarted(): Error {
  const error = new Error("core restarted");
  error.name = "CoreRestartedError";
  Object.assign(error, { code: "core_restarted" });
  return error;
}

function deferredOutcome() {
  return Promise.withResolvers<Outcome>();
}

function makeHarness(maxAttempts?: number) {
  const signals: AbortSignal[] = [];
  const pending: Array<ReturnType<typeof deferredOutcome>> = [];
  const commits: Uint8Array[] = [];
  const failures: GraphSnapshotFailure[] = [];
  const fetchSnapshot = vi.fn((signal: AbortSignal) => {
    signals.push(signal);
    const next = deferredOutcome();
    pending.push(next);
    return next.promise;
  });
  const loader = createGraphSnapshotLoader({
    fetchSnapshot,
    commit: (snapshot) => {
      commits.push(snapshot);
    },
    fail: (failure) => {
      failures.push(failure);
    },
    maxAttempts,
  });
  return { loader, signals, pending, commits, failures, fetchSnapshot };
}

describe("createGraphSnapshotLoader", () => {
  it("drops a superseded response that resolves after the newer load", async () => {
    const { loader, pending, commits } = makeHarness();
    const first = loader.load();
    const second = loader.load();
    const fresh = new Uint8Array([2]);
    pending[1]?.resolve({ ok: true, value: fresh });
    await second;
    pending[0]?.resolve({ ok: true, value: new Uint8Array([1]) });
    await first;
    expect(commits).toEqual([fresh]);
  });

  it("aborts the previous fetch signal when a new load starts", async () => {
    const { loader, signals, pending } = makeHarness();
    const first = loader.load();
    const second = loader.load();
    expect(signals.map((signal) => signal.aborted)).toEqual([true, false]);
    pending[1]?.resolve({ ok: true, value: new Uint8Array([2]) });
    pending[0]?.resolve({ ok: true, value: new Uint8Array([1]) });
    await Promise.all([first, second]);
  });

  it("retries a stale_generation outcome and commits the fresh snapshot", async () => {
    const { loader, signals, pending, commits, failures } = makeHarness();
    const load = loader.load();
    pending[0]?.resolve(staleOutcome);
    await Promise.resolve();
    await Promise.resolve();
    const fresh = new Uint8Array([3]);
    pending[1]?.resolve({ ok: true, value: fresh });
    await load;
    expect(signals).toHaveLength(2);
    expect(commits).toEqual([fresh]);
    expect(failures).toEqual([]);
  });

  it("retries a thrown CoreRestartedError and commits the fresh snapshot", async () => {
    const commits: Uint8Array[] = [];
    const failures: GraphSnapshotFailure[] = [];
    let calls = 0;
    const loader = createGraphSnapshotLoader({
      fetchSnapshot: () => {
        calls += 1;
        return calls === 1
          ? Promise.reject(thrownCoreRestarted())
          : Promise.resolve<Outcome>({ ok: true, value: new Uint8Array([4]) });
      },
      commit: (snapshot) => {
        commits.push(snapshot);
      },
      fail: (failure) => {
        failures.push(failure);
      },
    });
    await loader.load();
    expect(calls).toBe(2);
    expect(commits).toEqual([new Uint8Array([4])]);
    expect(failures).toEqual([]);
  });

  it("stops after the bounded attempts on repeated stale_generation outcomes", async () => {
    const { loader, signals, pending, commits, failures } = makeHarness();
    const load = loader.load();
    for (let attempt = 0; attempt < 3; attempt += 1) {
      pending[attempt]?.resolve(staleOutcome);
      await Promise.resolve();
      await Promise.resolve();
    }
    await load;
    expect(signals).toHaveLength(3);
    expect(commits).toEqual([]);
    expect(failures).toEqual([
      { kind: "outcome", code: "stale_generation", message: "stale generation" },
    ]);
  });

  it("fails without retrying a non-retryable outcome", async () => {
    const { loader, signals, pending, commits, failures } = makeHarness();
    const load = loader.load();
    pending[0]?.resolve(requestFailedOutcome);
    await load;
    expect(signals).toHaveLength(1);
    expect(commits).toEqual([]);
    expect(failures).toEqual([
      { kind: "outcome", code: "request_failed", message: "core exploded" },
    ]);
  });

  it("retries a core_restarted outcome inside the same load", async () => {
    const { loader, signals, pending, commits, failures } = makeHarness();
    const load = loader.load();
    pending[0]?.resolve(coreRestartedOutcome);
    await Promise.resolve();
    await Promise.resolve();
    pending[1]?.resolve({ ok: true, value: new Uint8Array([5]) });
    await load;
    expect(signals).toHaveLength(2);
    expect(commits).toEqual([new Uint8Array([5])]);
    expect(failures).toEqual([]);
  });

  it("drops a superseded load that fails with a retryable error", async () => {
    const { loader, signals, pending, commits, failures } = makeHarness();
    const first = loader.load();
    const second = loader.load();
    pending[0]?.reject(thrownCoreRestarted());
    await first;
    expect(signals).toHaveLength(2);
    expect(failures).toEqual([]);
    pending[1]?.resolve({ ok: true, value: new Uint8Array([6]) });
    await second;
    expect(commits).toEqual([new Uint8Array([6])]);
    expect(failures).toEqual([]);
  });

  it("routes a commit throw to fail without retrying", async () => {
    const failures: GraphSnapshotFailure[] = [];
    let fetches = 0;
    const loader = createGraphSnapshotLoader({
      fetchSnapshot: () => {
        fetches += 1;
        return Promise.resolve<Outcome>({
          ok: true,
          value: new Uint8Array([7]),
        });
      },
      commit: () => {
        throw new Error("No graph data returned from vault");
      },
      fail: (failure) => {
        failures.push(failure);
      },
    });
    await loader.load();
    expect(fetches).toBe(1);
    expect(failures).toHaveLength(1);
    const failure = failures[0];
    expect(failure?.kind).toBe("thrown");
    if (failure?.kind === "thrown") {
      expect(failure.error).toBeInstanceOf(Error);
      expect((failure.error as Error).message).toBe(
        "No graph data returned from vault",
      );
    }
  });

  it("cancel drops the in-flight response and a later load still commits", async () => {
    const { loader, pending, commits, failures } = makeHarness();
    const first = loader.load();
    loader.cancel();
    const second = loader.load();
    pending[0]?.resolve({ ok: true, value: new Uint8Array([8]) });
    await first;
    const fresh = new Uint8Array([9]);
    pending[1]?.resolve({ ok: true, value: fresh });
    await second;
    expect(commits).toEqual([fresh]);
    expect(failures).toEqual([]);
  });

  it("dispose drops the in-flight response and blocks later loads", async () => {
    const { loader, signals, pending, commits, failures } = makeHarness();
    const first = loader.load();
    loader.dispose();
    pending[0]?.resolve({ ok: true, value: new Uint8Array([10]) });
    await first;
    await loader.load();
    expect(signals).toHaveLength(1);
    expect(commits).toEqual([]);
    expect(failures).toEqual([]);
  });
});
