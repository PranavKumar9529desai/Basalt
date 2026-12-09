import { describe, expect, it, vi } from "vitest";
import { createFakePlatform, type FakePlatform } from "@workspace/platform/test-utils";
import type { VaultChangeBatch } from "@workspace/platform";
import type {
  BootStageEvent,
  IndexingCompletePayload,
} from "../../features/vault/types";
import {
  createVaultChangeIngress,
  type VaultChangeBatchView,
  type VaultChangeIngressDeps,
  type VaultChangeOwner,
} from "./vaultChangeIngress";

function makeBatch(
  overrides: Partial<VaultChangeBatch> = {},
): VaultChangeBatch {
  return {
    generation: 1,
    revision: 1,
    origin: "external",
    changes: [
      {
        path: "notes/a.md",
        oldPath: null,
        kind: "modified",
        mtime: null,
        tagsChanged: false,
        linksChanged: true,
        assetsChanged: false,
        structural: false,
      },
    ],
    truncated: false,
    needsTreeRefresh: false,
    needsLinkRefresh: true,
    needsAssetsRefresh: false,
    ...overrides,
  };
}

interface FakeOwner extends VaultChangeOwner {
  readonly state: {
    appliedBatches: VaultChangeBatchView[];
    resets: number;
    revalidates: number;
  };
  failApply: boolean;
}

function makeOwner(id: string): FakeOwner {
  const owner: FakeOwner = {
    id,
    failApply: false,
    state: { appliedBatches: [], resets: 0, revalidates: 0 },
    apply(batch) {
      if (owner.failApply) throw new Error("boom");
      owner.state.appliedBatches.push(batch);
    },
    reset() {
      owner.state.resets += 1;
    },
    revalidate() {
      owner.state.revalidates += 1;
    },
  };
  return owner;
}

interface Harness {
  platform: FakePlatform;
  deps: VaultChangeIngressDeps;
  events: {
    changes: VaultChangeBatchView[];
    stages: BootStageEvent[];
    indexingCompletes: IndexingCompletePayload[];
  };
  resolveListen: () => void;
}

function makeHarness(deferred = false): Harness {
  const platform = createFakePlatform();
  const events: Harness["events"] = {
    changes: [],
    stages: [],
    indexingCompletes: [],
  };
  const pending: Array<() => void> = [];
  const listen: VaultChangeIngressDeps["listen"] = (topic, handler) => {
    const installed = platform.listen(topic, handler);
    if (!deferred) return installed;
    return new Promise((resolve) => {
      pending.push(() => {
        void installed.then(resolve);
      });
    });
  };
  return {
    platform,
    events,
    resolveListen: () => {
      for (const resolve of pending.splice(0)) resolve();
    },
    deps: {
      listen,
      onChange: (batch) => {
        events.changes.push(batch);
      },
      onStage: (payload) => {
        events.stages.push(payload);
      },
      onIndexingComplete: (payload) => {
        events.indexingCompletes.push(payload);
      },
    },
  };
}

describe("vaultChangeIngress", () => {
  it("applies one injected batch exactly once to every registered owner", async () => {
    const harness = makeHarness();
    const ingress = createVaultChangeIngress(harness.deps);
    const tree = makeOwner("tree");
    const graph = makeOwner("graph");
    ingress.registerOwner(tree);
    ingress.registerOwner(graph);
    await ingress.listen();

    harness.platform.emit("vault://batch-file-changed", makeBatch());

    expect(tree.state.appliedBatches).toHaveLength(1);
    expect(graph.state.appliedBatches).toHaveLength(1);
    expect(tree.state.resets).toBe(0);
    expect(graph.state.revalidates).toBe(0);
    expect(tree.state.appliedBatches[0]).toEqual(
      expect.objectContaining({
        generation: 1,
        revision: 1,
        paths: new Set(["notes/a.md"]),
      }),
    );
    expect(harness.events.changes).toHaveLength(1);
    expect(harness.events.changes[0]?.paths).toEqual(new Set(["notes/a.md"]));
  });

  it("drops duplicate revisions and stale generations while resetting once on a generation move", async () => {
    const harness = makeHarness();
    const ingress = createVaultChangeIngress(harness.deps);
    const owner = makeOwner("tree");
    ingress.registerOwner(owner);
    await ingress.listen();

    ingress.injectBatch(makeBatch());
    ingress.injectBatch(makeBatch());
    ingress.injectBatch(makeBatch({ revision: 2 }));
    ingress.injectBatch(makeBatch({ generation: 2, revision: 1 }));
    ingress.injectBatch(makeBatch({ generation: 1, revision: 3 }));

    expect(owner.state.appliedBatches).toHaveLength(3);
    expect(owner.state.resets).toBe(1);
    expect(owner.state.appliedBatches.map((batch) => batch.revision)).toEqual([
      1, 2, 1,
    ]);
    expect(harness.events.changes).toHaveLength(3);
  });

  it("does not dispatch twice when the same owner id is registered again", async () => {
    const harness = makeHarness();
    const ingress = createVaultChangeIngress(harness.deps);
    const first = makeOwner("tree");
    const second = makeOwner("tree");
    ingress.registerOwner(first);
    ingress.registerOwner(second);
    await ingress.listen();

    ingress.injectBatch(makeBatch());

    expect(first.state.appliedBatches).toHaveLength(1);
    expect(second.state.appliedBatches).toHaveLength(0);
  });

  it("stops updating an owner once it unregisters", async () => {
    const harness = makeHarness();
    const ingress = createVaultChangeIngress(harness.deps);
    const owner = makeOwner("tree");
    const unregister = ingress.registerOwner(owner);
    await ingress.listen();

    ingress.injectBatch(makeBatch());
    unregister();
    ingress.injectBatch(makeBatch({ revision: 2 }));

    expect(owner.state.appliedBatches).toHaveLength(1);
    expect(owner.state.appliedBatches[0]?.revision).toBe(1);
  });

  it("isolates a failing owner from the rest of the dispatch", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const harness = makeHarness();
    const ingress = createVaultChangeIngress(harness.deps);
    const broken = makeOwner("broken");
    broken.failApply = true;
    const healthy = makeOwner("healthy");
    ingress.registerOwner(broken);
    ingress.registerOwner(healthy);
    await ingress.listen();

    ingress.injectBatch(makeBatch());

    expect(healthy.state.appliedBatches).toHaveLength(1);
    expect(broken.state.appliedBatches).toHaveLength(0);
    expect(harness.events.changes).toHaveLength(1);
    error.mockRestore();
  });

  it("installs every channel before resolving and replays buffered batches in arrival order", async () => {
    const harness = makeHarness(true);
    const ingress = createVaultChangeIngress(harness.deps);
    const owner = makeOwner("tree");
    ingress.registerOwner(owner);

    ingress.injectBatch(makeBatch());
    let resolved = false;
    const ready = ingress.listen().then(() => {
      resolved = true;
    });
    await Promise.resolve();
    expect(resolved).toBe(false);
    expect(owner.state.appliedBatches).toHaveLength(0);
    expect(harness.platform.listenerCount()).toBe(3);

    ingress.injectBatch(makeBatch({ generation: 2, revision: 1 }));
    ingress.injectBatch(makeBatch({ generation: 1, revision: 4 }));
    harness.resolveListen();
    await ready;

    expect(resolved).toBe(true);
    expect(owner.state.appliedBatches).toHaveLength(2);
    expect(owner.state.resets).toBe(1);
    expect(owner.state.appliedBatches.map((batch) => batch.generation)).toEqual([
      1, 2,
    ]);

    ingress.injectBatch(makeBatch({ generation: 2, revision: 2 }));
    expect(owner.state.appliedBatches).toHaveLength(3);
  });

  it("resets once on a stage generation move and revalidates on indexing completion", async () => {
    const harness = makeHarness();
    const ingress = createVaultChangeIngress(harness.deps);
    const owner = makeOwner("tree");
    ingress.registerOwner(owner);
    const stop = await ingress.listen();

    harness.platform.emit("vault::stage", { generation: 3, stage: "ready" });
    harness.platform.emit("vault::stage", { generation: 3, stage: "ready" });
    harness.platform.emit("vault://indexing-complete", {
      total: 1,
      duration_ms: 2,
    });

    expect(owner.state.resets).toBe(1);
    expect(owner.state.revalidates).toBe(1);
    expect(harness.events.stages).toEqual([{ generation: 3, stage: "ready" }]);
    expect(harness.events.indexingCompletes).toEqual([
      { total: 1, duration_ms: 2 },
    ]);
    stop();
    expect(harness.platform.listenerCount()).toBe(0);
  });

  it("drops a batch from a generation adopted by the focus pull", async () => {
    const harness = makeHarness();
    const ingress = createVaultChangeIngress(harness.deps);
    const owner = makeOwner("tree");
    ingress.registerOwner(owner);
    await ingress.listen();

    ingress.reconcile({ generation: 4, revision: 7 });
    ingress.injectBatch(makeBatch({ generation: 3, revision: 8 }));

    expect(owner.state.resets).toBe(1);
    expect(owner.state.appliedBatches).toHaveLength(0);
    expect(owner.state.revalidates).toBe(1);
  });
});
