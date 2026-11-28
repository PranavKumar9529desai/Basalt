import { describe, expect, it, vi, type Mock } from "vitest";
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

interface Harness {
  deps: VaultChangeIngressDeps;
  captured: Record<string, (payload: unknown) => void>;
  resolveListen: () => void;
}

function makeHarness(deferred = false): Harness {
  const captured: Record<string, (payload: unknown) => void> = {};
  const pending: Array<() => void> = [];
  return {
    captured,
    resolveListen: () => {
      for (const resolve of pending.splice(0)) resolve();
    },
    deps: {
      listen: <T>(topic: string, handler: (payload: T) => void) => {
        captured[topic] = handler as (payload: unknown) => void;
        if (!deferred) return Promise.resolve(() => {});
        return new Promise<() => void>((resolve) => {
          pending.push(() => resolve(() => {}));
        });
      },
      onChange: vi.fn((_batch: VaultChangeBatchView) => {}),
      onStage: vi.fn((_payload: BootStageEvent) => {}),
      onIndexingComplete: vi.fn((_payload: IndexingCompletePayload) => {}),
    },
  };
}

interface SpyOwner extends VaultChangeOwner {
  apply: Mock<(_batch: VaultChangeBatchView) => void>;
  reset: Mock<() => void>;
  revalidate: Mock<() => void>;
}

function makeOwner(id: string): SpyOwner {
  return {
    id,
    apply: vi.fn((_batch: VaultChangeBatchView) => {}),
    reset: vi.fn(),
    revalidate: vi.fn(),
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

    ingress.injectBatch(makeBatch());

    expect(tree.apply).toHaveBeenCalledTimes(1);
    expect(graph.apply).toHaveBeenCalledTimes(1);
    expect(tree.reset).not.toHaveBeenCalled();
    expect(graph.revalidate).not.toHaveBeenCalled();
    expect(tree.apply).toHaveBeenCalledWith(
      expect.objectContaining({
        generation: 1,
        revision: 1,
        paths: new Set(["notes/a.md"]),
      }),
    );
    expect(harness.deps.onChange).toHaveBeenCalledTimes(1);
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

    expect(owner.apply).toHaveBeenCalledTimes(3);
    expect(owner.reset).toHaveBeenCalledTimes(1);
    expect(owner.apply.mock.calls.map(([batch]) => batch.revision)).toEqual([
      1, 2, 1,
    ]);
    expect(harness.deps.onChange).toHaveBeenCalledTimes(3);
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

    expect(first.apply).toHaveBeenCalledTimes(1);
    expect(second.apply).not.toHaveBeenCalled();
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

    expect(owner.apply).toHaveBeenCalledTimes(1);
  });

  it("isolates a failing owner from the rest of the dispatch", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const harness = makeHarness();
    const ingress = createVaultChangeIngress(harness.deps);
    const broken = makeOwner("broken");
    broken.apply.mockImplementation(() => {
      throw new Error("boom");
    });
    const healthy = makeOwner("healthy");
    ingress.registerOwner(broken);
    ingress.registerOwner(healthy);
    await ingress.listen();

    ingress.injectBatch(makeBatch());

    expect(healthy.apply).toHaveBeenCalledTimes(1);
    expect(harness.deps.onChange).toHaveBeenCalledTimes(1);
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
    expect(owner.apply).not.toHaveBeenCalled();

    ingress.injectBatch(makeBatch({ generation: 2, revision: 1 }));
    ingress.injectBatch(makeBatch({ generation: 1, revision: 4 }));
    harness.resolveListen();
    await ready;

    expect(resolved).toBe(true);
    expect(owner.apply).toHaveBeenCalledTimes(2);
    expect(owner.reset).toHaveBeenCalledTimes(1);
    expect(owner.apply.mock.calls.map(([batch]) => batch.generation)).toEqual([
      1, 2,
    ]);

    ingress.injectBatch(makeBatch({ generation: 2, revision: 2 }));
    expect(owner.apply).toHaveBeenCalledTimes(3);
  });

  it("resets once on a stage generation move and revalidates on indexing completion", async () => {
    const harness = makeHarness();
    const ingress = createVaultChangeIngress(harness.deps);
    const owner = makeOwner("tree");
    ingress.registerOwner(owner);
    const stop = await ingress.listen();

    harness.captured["vault::stage"]({ generation: 3, stage: "ready" });
    harness.captured["vault::stage"]({ generation: 3, stage: "ready" });
    harness.captured["vault://indexing-complete"]({
      total: 1,
      duration_ms: 2,
    });

    expect(owner.reset).toHaveBeenCalledTimes(1);
    expect(owner.revalidate).toHaveBeenCalledTimes(1);
    expect(harness.deps.onStage).toHaveBeenCalledTimes(1);
    expect(harness.deps.onIndexingComplete).toHaveBeenCalledTimes(1);
    stop();
  });

  it("drops a batch from a generation adopted by the focus pull", async () => {
    const harness = makeHarness();
    const ingress = createVaultChangeIngress(harness.deps);
    const owner = makeOwner("tree");
    ingress.registerOwner(owner);
    await ingress.listen();

    ingress.reconcile({ generation: 4, revision: 7 });
    ingress.injectBatch(makeBatch({ generation: 3, revision: 8 }));

    expect(owner.reset).toHaveBeenCalledTimes(1);
    expect(owner.apply).not.toHaveBeenCalled();
  });
});
