import type { VaultChangeBatch } from "@workspace/platform";
import type { DisposableStore } from "@workspace/utils";
import type { EventBus } from "./EventBus";
import type { CoreTransport } from "./transport";
import type {
  BootStagePayload,
  FocusTargetLike,
  IndexingCompletePayload,
  IndexingProgressPayload,
  ThemeBundlePayload,
  VaultChangeBatchView,
  VaultRevisionPayload,
} from "./types";

export interface EventIngressDeps {
  transport: CoreTransport;
  events: EventBus;
  store: DisposableStore;
  focusTarget?: FocusTargetLike | null;
  visibilityTarget?: FocusTargetLike | null;
  schedule?: (callback: () => void) => void;
}

export interface EventIngressSnapshot {
  epoch: number;
  generation: number | null;
  revision: number;
}

export interface EventIngress {
  /** Drop generation/revision tracking so the next batch or stage starts a fresh epoch. */
  resetEpoch(reason?: string): void;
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
  const { transport, events, store } = deps;
  const schedule = deps.schedule ?? queueMicrotask;

  let epoch = 0;
  let generation: number | null = null;
  let stagedGeneration: number | null = null;
  let revision = 0;

  let focusScheduled = false;
  let focusInFlight: Promise<void> | null = null;
  let disposed = false;
  store.add(() => {
    disposed = true;
  });

  const snapshot = (): EventIngressSnapshot => ({
    epoch,
    generation,
    revision,
  });

  function emitReset(reason: string): void {
    epoch += 1;
    events.emit("vault:reset", { epoch, generation, reason });
  }

  function resetEpoch(reason = "manual"): void {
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
      return;
    }
    if (raw.revision <= revision) return;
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
    const callEpoch = epoch;
    focusInFlight = (async () => {
      try {
        const host = await transport.query("get_vault_revision");
        if (disposed || callEpoch !== epoch) return;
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
    transport.listen<VaultChangeBatch>(
      "vault://batch-file-changed",
      acceptBatch,
    ),
  );
  store.add(transport.listen<BootStagePayload>("vault::stage", acceptStage));
  // Indexing reports carry no generation on the current wire shape, so
  // the fence is epoch-based: after a reset with no generation adopted
  // yet, a late report belongs to the superseded vault. A numeric
  // `generation` field, when present, has to match the adopted one.
  function acceptIndexing(payload: object): boolean {
    const tagged = (payload as { generation?: unknown }).generation;
    if (typeof tagged === "number") {
      return generation !== null ? tagged === generation : epoch === 0;
    }
    return generation !== null || epoch === 0;
  }

  store.add(
    transport.listen<IndexingCompletePayload>(
      "vault://indexing-complete",
      (payload) => {
        if (acceptIndexing(payload)) {
          events.emit("vault:indexing-complete", payload);
        }
      },
    ),
  );
  store.add(
    transport.listen<IndexingProgressPayload>(
      "vault://indexing-progress",
      (payload) => {
        if (acceptIndexing(payload)) {
          events.emit("vault:indexing-progress", payload);
        }
      },
    ),
  );
  store.add(
    transport.listen<ThemeBundlePayload>("theme:bundle-updated", (payload) =>
      events.emit("theme:bundle-updated", payload),
    ),
  );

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

  return { resetEpoch, requestFocusCheck, snapshot };
}
