import { listen as platformListen } from "@workspace/platform";
import type { VaultChangeBatch } from "@workspace/platform";
import type { DisposableStore } from "@workspace/utils/pure";
import type { EventBus } from "./EventBus";
import type {
  BootStagePayload,
  FocusTargetLike,
  IndexingCompletePayload,
  IndexingProgressPayload,
  ThemeBundlePayload,
  VaultChangeBatchView,
  VaultEventDroppedReason,
  VaultRevisionPayload,
} from "./types";

export type IngressListen = <T>(
  topic: string,
  handler: (payload: T) => void,
) => Promise<() => void>;

export interface EventIngressTransport {
  onEvent?<T>(
    topic: string,
    handler: (payload: T) => void,
  ): () => void;
  onReset?(handler: (reason: string) => void): () => void;
  adoptGeneration?(generation: number): void;
}

export interface EventIngressDeps {
  /** Direct transport whose framed event subscription feeds this ingress. */
  transport: EventIngressTransport;
  getRevision: () => Promise<VaultRevisionPayload>;
  /** Legacy raw listener, used only when the transport lacks event framing. */
  listen?: IngressListen;
  events: EventBus;
  store: DisposableStore;
  focusTarget?: FocusTargetLike | null;
  visibilityTarget?: FocusTargetLike | null;
  schedule?: (callback: () => void) => void;
}

export interface EventIngressSnapshot {
  ingressEpoch: number;
  generation: number | null;
  revision: number;
  /** Cumulative transport events fenced at ingress (see `vault:event-dropped`). */
  droppedEvents: number;
}

export interface EventIngress {
  /** Drop generation/revision tracking so the next batch or stage starts a fresh ingress epoch. */
  resetIngressEpoch(reason?: string): void;
  /** Run one coalesced focus revision check now (also scheduled by focus signals). */
  requestFocusCheck(): void;
  snapshot(): EventIngressSnapshot;
}

/**
 * Installs every transport subscription behind `app.events` on one
 * DisposableStore (ADR-0139): vault batches, boot stage, indexing progress
 * and completion, theme bundles, and the coalesced focus revision pull.
 */
export function createEventIngress(deps: EventIngressDeps): EventIngress {
  const { events, store } = deps;
  const listen: IngressListen = deps.listen ?? platformListen;
  const schedule = deps.schedule ?? queueMicrotask;
  const framedByTransport = typeof deps.transport.onEvent === "function";
  const subscribe = <T>(
    topic: string,
    handler: (payload: T) => void,
  ): (() => void) | Promise<() => void> => {
    if (framedByTransport) {
      return deps.transport.onEvent!<T>(topic, handler);
    }
    return listen<T>(topic, handler);
  };

  let ingressEpoch = 0;
  let generation: number | null = null;
  let stagedGeneration: number | null = null;
  let revision = 0;
  let droppedEvents = 0;

  let focusScheduled = false;
  let focusInFlight: Promise<void> | null = null;
  let disposed = false;
  store.add(() => {
    disposed = true;
  });

  const snapshot = (): EventIngressSnapshot => ({
    ingressEpoch,
    generation,
    revision,
    droppedEvents,
  });

  // A fenced event still advances observable accounting, so a dropped
  // terminal event (indexing-complete) stays visible in the count.
  function recordDrop(
    topic: string,
    reason: VaultEventDroppedReason,
    terminal = false,
  ): void {
    droppedEvents += 1;
    events.emit("vault:event-dropped", {
      topic,
      reason,
      terminal,
      droppedEvents,
      ingressEpoch,
      generation,
    });
  }

  function emitReset(reason: string): void {
    ingressEpoch += 1;
    events.emit("vault:reset", { ingressEpoch, generation, reason });
  }

  function resetIngressEpoch(reason = "manual"): void {
    generation = null;
    stagedGeneration = null;
    revision = 0;
    emitReset(reason);
  }

  function acceptBatch(raw: VaultChangeBatch): void {
    if (generation === null) {
      generation = raw.generation;
    } else if (raw.generation > generation) {
      generation = raw.generation;
      revision = 0;
      emitReset("generation-advanced");
    } else if (raw.generation < generation) {
      // A replay from a superseded generation; a respawned core restarts at
      // generation 1, so its first contact arrives through reconcile/stage
      // or an explicit resetEpoch instead of this stale path.
      recordDrop("vault://batch-file-changed", "stale-generation");
      return;
    }
    if (raw.revision <= revision) {
      recordDrop("vault://batch-file-changed", "stale-revision");
      return;
    }
    revision = raw.revision;

    const batch: VaultChangeBatchView = {
      ...raw,
      paths: new Set(raw.changes.map((change) => change.path)),
    };
    events.emit("vault:changed", batch);
    // Self-writes (`origin: "app"`) still invalidate link/index surfaces via
    // `vault:changed`, but stay off the external-change path below: the
    // editor already knows its own saves.
    if (raw.origin !== "app") {
      events.emit("vault:external-changed", batch);
    }
    // Typed sub-events (ADR-0140 decision 7), classified once here beside
    // the global events above. A truncated batch's change list is capped,
    // so it forces every sub-event the existing consumers re-derive on.
    if (raw.needsTreeRefresh || raw.truncated) {
      events.emit("vault:structure-changed", batch);
    }
    if (raw.needsLinkRefresh || raw.truncated) {
      events.emit("vault:links-changed", batch);
    }
  }

  function acceptStage(payload: BootStagePayload): void {
    if (payload.generation === stagedGeneration) return;
    stagedGeneration = payload.generation;
    if (generation === null) {
      generation = payload.generation;
    } else if (payload.generation !== generation) {
      // A boot stage is authoritative for its epoch: a higher generation is
      // a vault switch, a lower one a respawned core re-attaching the vault.
      generation = payload.generation;
      revision = 0;
      emitReset("stage");
    }
    events.emit("vault:stage", payload);
  }

  function reconcile(next: VaultRevisionPayload): void {
    if (generation === null) {
      generation = next.generation;
    } else if (next.generation !== generation) {
      // The focus pull is a fresh authoritative read, so a lower generation
      // here means the core respawned and restarted its counter.
      generation = next.generation;
      revision = 0;
      emitReset("focus-reconcile");
    }
    if (next.revision > revision) {
      const previousRevision = revision;
      revision = next.revision;
      events.emit("vault:revalidated", {
        generation: next.generation,
        revision: next.revision,
        previousRevision,
      });
    }
  }

  function pullRevision(): Promise<void> {
    if (disposed) return Promise.resolve();
    if (focusInFlight) return focusInFlight;
    const callEpoch = ingressEpoch;
    focusInFlight = (async () => {
      try {
        const host = await deps.getRevision();
        if (disposed || callEpoch !== ingressEpoch) return;
        reconcile({
          generation: Number(host.generation),
          revision: Number(host.revision),
        });
      } catch (err) {
        console.error("[eventIngress] get_vault_revision failed:", err);
      } finally {
        focusInFlight = null;
      }
    })();
    return focusInFlight;
  }

  function requestFocusCheck(): void {
    if (focusScheduled || focusInFlight) return;
    focusScheduled = true;
    schedule(() => {
      focusScheduled = false;
      void pullRevision();
    });
  }

  store.add(
    subscribe<VaultChangeBatch>(
      "vault://batch-file-changed",
      acceptBatch,
    ),
  );
  store.add(subscribe<BootStagePayload>("vault::stage", acceptStage));
  // On the v5 direct transport every event frame is already fenced by its
  // `(coreInstanceId, vaultEpoch)` header before reaching this handler, so
  // indexing reports after a reset/respawn are valid first-contact frames.
  // The ingress-epoch fallback only gates legacy unframed `listen`.
  // A numeric `generation` field, when present, is checked against the adopted one.
  function indexingDropReason(payload: object): VaultEventDroppedReason | null {
    const tagged = (payload as { generation?: unknown }).generation;
    if (typeof tagged === "number") {
      if (generation !== null) {
        return tagged === generation ? null : "generation-mismatch";
      }
      return framedByTransport || ingressEpoch === 0
        ? null
        : "stale-ingress-epoch";
    }
    return framedByTransport || generation !== null || ingressEpoch === 0
      ? null
      : "stale-ingress-epoch";
  }

  store.add(
    subscribe<IndexingCompletePayload>(
      "vault://indexing-complete",
      (payload) => {
        const reason = indexingDropReason(payload);
        if (reason === null) {
          events.emit("vault:indexing-complete", payload);
        } else {
          recordDrop("vault://indexing-complete", reason, true);
        }
      },
    ),
  );
  store.add(
    subscribe<IndexingProgressPayload>(
      "vault://indexing-progress",
      (payload) => {
        const reason = indexingDropReason(payload);
        if (reason === null) {
          events.emit("vault:indexing-progress", payload);
        } else {
          recordDrop("vault://indexing-progress", reason);
        }
      },
    ),
  );
  store.add(
    subscribe<ThemeBundlePayload>("theme:bundle-updated", (payload) =>
      events.emit("theme:bundle-updated", payload),
    ),
  );

  if (typeof deps.transport.onReset === "function") {
    store.add(
      deps.transport.onReset((reason) => {
        if (disposed) return;
        const nextReason =
          reason === "event-overflow" || reason === "core-respawn"
            ? reason
            : reason || "core-respawn";
        resetIngressEpoch(nextReason);
      }),
    );
  }

  store.add(events.on("app:focus", () => requestFocusCheck()));

  const focusTarget = deps.focusTarget ?? null;
  if (focusTarget) {
    store.addEventListener(focusTarget as EventTarget, "focus", () => {
      requestFocusCheck();
    });
  }
  const visibilityTarget = deps.visibilityTarget ?? null;
  if (visibilityTarget) {
    store.addEventListener(
      visibilityTarget as EventTarget,
      "visibilitychange",
      () => {
        if (visibilityTarget.visibilityState !== "hidden") requestFocusCheck();
      },
    );
  }

  return { resetIngressEpoch, requestFocusCheck, snapshot };
}
