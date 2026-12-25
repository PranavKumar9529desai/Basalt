import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { VaultChangeBatch } from "@workspace/platform";
import { DisposableStore } from "@workspace/utils/pure";
import { createApp, type App } from "./index";
import { EventBus } from "./EventBus";
import { createEventIngress, type EventIngress } from "./eventIngress";
import { createFakeTransport, type FakeTransport } from "./testing";
import type { VaultEventDroppedPayload, VaultRevisionPayload } from "./types";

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
        linksChanged: false,
        structural: false,
      },
    ],
    truncated: false,
    needsTreeRefresh: false,
    needsLinkRefresh: false,
    ...overrides,
  };
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("createEventIngress typed classification", () => {
  let transport: FakeTransport;
  let events: EventBus;
  let store: DisposableStore;
  let ingress: EventIngress;
  const seen = {
    changed: [] as number[],
    external: [] as number[],
    structure: [] as number[],
    links: [] as number[],
    order: [] as string[],
  };

  beforeEach(() => {
    seen.changed.length = 0;
    seen.external.length = 0;
    seen.structure.length = 0;
    seen.links.length = 0;
    seen.order.length = 0;
    transport = createFakeTransport();
    events = new EventBus();
    store = new DisposableStore();
    ingress = createEventIngress({
      transport,
      getRevision: async () => {
        const outcome = await transport.send("get_vault_revision");
        if (!outcome.ok) throw new Error(outcome.error.message);
        return outcome.value as VaultRevisionPayload;
      },
      listen: transport.listen,
      events,
      store,
      focusTarget: null,
      visibilityTarget: null,
    });
    for (const [topic, bucket] of [
      ["vault:changed", seen.changed],
      ["vault:external-changed", seen.external],
      ["vault:structure-changed", seen.structure],
      ["vault:links-changed", seen.links],
    ] as const) {
      events.on(topic, (batch) => {
        bucket.push(batch.revision);
        seen.order.push(topic);
      });
    }
  });

  afterEach(() => {
    store.dispose();
  });

  it("classifies each batch once from its flags and origin, beside the global events", () => {
    const emit = (batch: VaultChangeBatch) =>
      transport.emit("vault://batch-file-changed", batch);

    emit(makeBatch({ revision: 1, needsTreeRefresh: true }));
    emit(makeBatch({ revision: 2, needsLinkRefresh: true }));
    emit(makeBatch({ revision: 3 }));
    emit(
      makeBatch({
        revision: 4,
        needsTreeRefresh: true,
        needsLinkRefresh: true,
      }),
    );
    emit(makeBatch({ revision: 5 }));
    // App-origin self-writes classify like any batch but stay off external.
    emit(
      makeBatch({
        revision: 6,
        origin: "app",
        needsLinkRefresh: true,
      }),
    );
    // A truncated batch forces every sub-event consumers re-derive on.
    emit(makeBatch({ revision: 7, truncated: true }));

    expect(seen.changed).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(seen.external).toEqual([1, 2, 3, 4, 5, 7]);
    expect(seen.structure).toEqual([1, 4, 7]);
    expect(seen.links).toEqual([2, 4, 6, 7]);
    // The legacy pair keeps its adjacency and payload; typed events follow.
    expect(seen.order.slice(0, 3)).toEqual([
      "vault:changed",
      "vault:external-changed",
      "vault:structure-changed",
    ]);
  });

  it("accounts dropped batches instead of losing them silently", () => {
    const dropped: VaultEventDroppedPayload[] = [];
    events.on("vault:event-dropped", (payload) => dropped.push(payload));
    const emit = (batch: VaultChangeBatch) =>
      transport.emit("vault://batch-file-changed", batch);

    emit(makeBatch({ generation: 2, revision: 3 }));
    emit(makeBatch({ generation: 1, revision: 4 }));
    emit(makeBatch({ generation: 2, revision: 3 }));

    expect(seen.changed).toEqual([3]);
    expect(dropped).toEqual([
      {
        topic: "vault://batch-file-changed",
        reason: "stale-generation",
        terminal: false,
        droppedEvents: 1,
        ingressEpoch: 0,
        generation: 2,
      },
      {
        topic: "vault://batch-file-changed",
        reason: "stale-revision",
        terminal: false,
        droppedEvents: 2,
        ingressEpoch: 0,
        generation: 2,
      },
    ]);
    expect(ingress.snapshot()).toMatchObject({ droppedEvents: 2 });
  });

  it("accounts dropped indexing events on legacy unframed listen, terminal complete included", () => {
    const legacyStore = new DisposableStore();
    const legacyEvents = new EventBus();
    const legacyIngress = createEventIngress({
      transport: {},
      getRevision: async () => ({ generation: 1, revision: 0 }),
      listen: transport.listen,
      events: legacyEvents,
      store: legacyStore,
      focusTarget: null,
      visibilityTarget: null,
    });
    const dropped: VaultEventDroppedPayload[] = [];
    const complete: unknown[] = [];
    legacyEvents.on("vault:event-dropped", (payload) => dropped.push(payload));
    legacyEvents.on("vault:indexing-complete", (payload) => complete.push(payload));

    transport.emit("vault::stage", { generation: 3, stage: "ready" });
    transport.emit("vault://indexing-progress", {
      total: 4,
      indexed: 1,
      percentage: 25,
      phase: "indexing",
      generation: 2,
    });
    transport.emit("vault://indexing-complete", {
      total: 4,
      duration_ms: 9,
      generation: 3,
    });
    expect(complete).toEqual([{ total: 4, duration_ms: 9, generation: 3 }]);

    legacyIngress.resetIngressEpoch("vault-switch");
    transport.emit("vault://indexing-progress", {
      total: 4,
      indexed: 3,
      percentage: 75,
      phase: "indexing",
    });
    transport.emit("vault://indexing-complete", { total: 4, duration_ms: 9 });

    expect(complete).toHaveLength(1);
    expect(dropped).toEqual([
      {
        topic: "vault://indexing-progress",
        reason: "generation-mismatch",
        terminal: false,
        droppedEvents: 1,
        ingressEpoch: 0,
        generation: 3,
      },
      {
        topic: "vault://indexing-progress",
        reason: "stale-ingress-epoch",
        terminal: false,
        droppedEvents: 2,
        ingressEpoch: 1,
        generation: null,
      },
      {
        topic: "vault://indexing-complete",
        reason: "stale-ingress-epoch",
        terminal: true,
        droppedEvents: 3,
        ingressEpoch: 1,
        generation: null,
      },
    ]);
    expect(legacyIngress.snapshot().droppedEvents).toBe(3);
    legacyStore.dispose();
  });

  it("accepts post-reset indexing events on framed direct transport", () => {
    const dropped: VaultEventDroppedPayload[] = [];
    const progress: unknown[] = [];
    const complete: unknown[] = [];
    events.on("vault:event-dropped", (payload) => dropped.push(payload));
    events.on("vault:indexing-progress", (payload) => progress.push(payload));
    events.on("vault:indexing-complete", (payload) => complete.push(payload));

    ingress.resetIngressEpoch("vault-switch");
    expect(ingress.snapshot()).toMatchObject({ ingressEpoch: 1, generation: null });

    transport.emit("vault://indexing-progress", {
      total: 4,
      indexed: 2,
      percentage: 50,
      phase: "indexing",
    });
    transport.emit("vault://indexing-complete", { total: 4, duration_ms: 9 });

    expect(progress).toEqual([
      { total: 4, indexed: 2, percentage: 50, phase: "indexing" },
    ]);
    expect(complete).toEqual([{ total: 4, duration_ms: 9 }]);
    expect(dropped).toEqual([]);
  });
});

describe("createApp dropped terminal indexing-complete", () => {
  let transport: FakeTransport;
  let app: App;

  beforeEach(() => {
    transport = createFakeTransport();
    app = createApp({ directTransport: transport, listen: transport.listen, focusTarget: null, visibilityTarget: null });
  });

  afterEach(() => {
    app.dispose();
  });

  it("delivers post-reset indexing complete and reconciles generation on focus pull", async () => {
    const dropped: VaultEventDroppedPayload[] = [];
    const complete: unknown[] = [];
    app.events.on("vault:event-dropped", (payload) => dropped.push(payload));
    app.events.on("vault:indexing-complete", (payload) =>
      complete.push(payload),
    );

    transport.emit("vault://indexing-progress", {
      total: 4,
      indexed: 1,
      percentage: 25,
      phase: "indexing",
    });
    expect(app.vault.isIndexing).toBe(true);

    app.resetIngressEpoch("vault-switch");
    expect(app.vault.isIndexing).toBe(false);

    transport.emit("vault://indexing-complete", { total: 4, duration_ms: 9 });
    expect(complete).toEqual([{ total: 4, duration_ms: 9 }]);
    expect(app.vault.isIndexing).toBe(false);
    expect(dropped).toEqual([]);

    // The focus pull is the recovery path: adopting the respawned core's
    // generation resets transient indexing state instead of stranding it.
    transport.emit("vault::stage", { generation: 2, stage: "ready" });
    transport.emit("vault://indexing-progress", {
      total: 6,
      indexed: 2,
      percentage: 33,
      phase: "indexing",
    });
    expect(app.vault.isIndexing).toBe(true);

    transport.setResult("get_vault_revision", { generation: 1, revision: 2 });
    app.requestFocusCheck();
    await flush();
    expect(app.vault.isIndexing).toBe(false);
    expect(app.vault.indexingProgress).toBeNull();
  });
});


describe("createEventIngress direct transport reset lifecycle", () => {
  let transport: FakeTransport;
  let events: EventBus;
  let store: DisposableStore;
  let ingress: EventIngress;

  beforeEach(() => {
    transport = createFakeTransport();
    events = new EventBus();
    store = new DisposableStore();
    ingress = createEventIngress({
      transport,
      getRevision: async () => {
        const outcome = await transport.send("get_vault_revision");
        if (!outcome.ok) throw new Error(outcome.error.message);
        return outcome.value as VaultRevisionPayload;
      },
      listen: transport.listen,
      events,
      store,
      focusTarget: null,
      visibilityTarget: null,
    });
  });

  afterEach(() => {
    store.dispose();
  });

  it("subscribes through the direct transport event surface and releases it", () => {
    expect(transport.listenerCount()).toBe(5);
    store.dispose();
    expect(transport.listenerCount()).toBe(0);
  });

  it("auto-resets on core respawn and accepts first-frame indexing from the new core", () => {
    const resets: unknown[] = [];
    const progress: unknown[] = [];
    const complete: unknown[] = [];
    events.on("vault:reset", (payload) => resets.push(payload));
    events.on("vault:indexing-progress", (payload) => progress.push(payload));
    events.on("vault:indexing-complete", (payload) => complete.push(payload));

    transport.emit("vault::stage", { generation: 3, stage: "ready" });
    transport.emit("vault://indexing-complete", {
      total: 2,
      duration_ms: 1,
    });
    expect(complete).toEqual([{ total: 2, duration_ms: 1 }]);

    transport.triggerReset("core-respawn");
    expect(resets).toEqual([
      { ingressEpoch: 1, generation: null, reason: "core-respawn" },
    ]);

    // On framed v5 transport, DirectTransport has already verified the new
    // core's `(coreInstanceId, vaultEpoch)` header before invoking listeners.
    transport.emit("vault://indexing-progress", {
      total: 4,
      indexed: 1,
      percentage: 25,
      phase: "indexing",
    });
    transport.emit("vault://indexing-complete", {
      total: 4,
      duration_ms: 5,
    });
    expect(progress).toEqual([
      { total: 4, indexed: 1, percentage: 25, phase: "indexing" },
    ]);
    expect(complete).toEqual([
      { total: 2, duration_ms: 1 },
      { total: 4, duration_ms: 5 },
    ]);
    expect(ingress.snapshot().droppedEvents).toBe(0);
  });

  it("resets on an overflow reset frame so replay starts from a clean fence", () => {
    const resets: unknown[] = [];
    events.on("vault:reset", (payload) => resets.push(payload));

    transport.triggerReset("event-overflow");
    expect(resets).toEqual([
      { ingressEpoch: 1, generation: null, reason: "event-overflow" },
    ]);
    transport.emit("vault::stage", { generation: 2, stage: "ready" });
    expect(ingress.snapshot().generation).toBe(2);
  });

  it("pairs with DirectTransport to accept respawn first-frame indexing and drop stale frames", async () => {
    const { createDirectTransport } = await import("@workspace/platform");
    const { encodeDirectEvent } = await import(
      "../../../../../../packages/platform/src/wire/directFrame"
    );
    const makePort = () => ({
      onmessage: null as ((event: { data: unknown }) => void) | null,
      onclose: null as (() => void) | null,
      postMessage: () => {},
      start: () => {},
      close: () => {},
    });
    const port1 = makePort();
    const port2 = makePort();
    const direct = createDirectTransport();
    direct.attachPort(port1);

    const directEvents = new EventBus();
    const directStore = new DisposableStore();
    createEventIngress({
      transport: direct,
      getRevision: async () => ({ generation: 1, revision: 0 }),
      events: directEvents,
      store: directStore,
      focusTarget: null,
      visibilityTarget: null,
    });

    const progress: unknown[] = [];
    const complete: unknown[] = [];
    directEvents.on("vault:indexing-progress", (p) => progress.push(p));
    directEvents.on("vault:indexing-complete", (p) => complete.push(p));

    port1.onmessage?.({
      data: encodeDirectEvent(1, 2, "vault::stage", {
        generation: 2,
        stage: "ready",
      }),
    });

    // Respawn onto a new port (coreInstanceId=2, vaultEpoch=1).
    direct.attachPort(port2);
    // Late frame from superseded port/core is dropped before reaching ingress.
    port1.onmessage?.({
      data: encodeDirectEvent(1, 2, "vault://indexing-complete", {
        total: 99,
        duration_ms: 99,
      }),
    });
    // First frames from the respawned core arrive BEFORE vault::stage.
    port2.onmessage?.({
      data: encodeDirectEvent(2, 1, "vault://indexing-progress", {
        total: 10,
        indexed: 5,
        percentage: 50,
        phase: "indexing",
      }),
    });
    // Stale lower-epoch frame on the new port is dropped by header fencing.
    port2.onmessage?.({
      data: encodeDirectEvent(2, 0, "vault://indexing-complete", {
        total: 88,
        duration_ms: 88,
      }),
    });
    port2.onmessage?.({
      data: encodeDirectEvent(2, 1, "vault://indexing-complete", {
        total: 10,
        duration_ms: 12,
      }),
    });

    expect(progress).toEqual([
      { total: 10, indexed: 5, percentage: 50, phase: "indexing" },
    ]);
    expect(complete).toEqual([{ total: 10, duration_ms: 12 }]);
    directStore.dispose();
  });
});
