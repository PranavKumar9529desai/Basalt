import {
  expectSuccess,
  type EndpointTables,
} from "@workspace/platform";
import { basename } from "@workspace/utils/pure";
import type { EventBus } from "./EventBus";
import type {
  IndexingProgressPayload,
  VaultRevisionPayload,
} from "./types";

/** Vault-tree sort orders, mirroring the generated `FileSortOrder` union. */
export type VaultTreeSortOrder =
  "name-asc" | "name-desc" | "mtime-desc" | "mtime-asc" | "ctime-desc" | "ctime-asc";

/** Live indexing progress, as last reported on `vault:indexing-progress`. */
export type VaultIndexingProgress = IndexingProgressPayload;

/**
 * The single hub-owned indexing snapshot (ADR-0140 decision 43): every
 * consumer (status bar, editor/view services gate) reads this object
 * instead of keeping a private copy of the progress/settled state.
 * `settleEpoch` bumps once per completed indexing run — including a
 * run that completes via a terminal 100% progress report and a
 * `vault:reset` — so settled subscribers can dedupe by epoch.
 */
export interface VaultIndexingSnapshot {
  isIndexing: boolean;
  progress: IndexingProgressPayload | null;
  settleEpoch: number;
}

function progressEqual(
  a: IndexingProgressPayload | null,
  b: IndexingProgressPayload | null,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.total === b.total &&
    a.indexed === b.indexed &&
    a.percentage === b.percentage &&
    a.phase === b.phase
  );
}

/**
 * Session facts the wiring layer seeds after boot / vault switch. Fields
 * left undefined keep their current values; `vaultPath: null` clears the
 * session (and the derived name) again.
 */
export interface VaultSessionInfo {
  vaultPath?: string | null;
  vaultName?: string | null;
  bootReady?: boolean;
}

/**
 * Vault session + indexing ownership on the hub, plus the two
 * flight-deduped pulls the ingress and tree surfaces share
 * (`getRevision`, `getTreeBytes`). Per-endpoint CRUD lives on
 * `app.endpoints` (the generated tables), not here. The snapshot
 * consumers (StatusBar and
 * session wiring) read synchronously. The snapshot tracks
 * `vault:indexing-progress`, `vault:indexing-complete`, `vault:reset`
 * and `vault:stage` on `app.events`; session identity itself is seeded
 * through {@link setSessionInfo} because the boot result, not an event,
 * carries the vault path.
 */
export class VaultClient {
  private sessionVaultPath: string | null = null;
  private sessionVaultName: string | null = null;
  private sessionBootReady = false;
  private snapshot: VaultIndexingSnapshot = {
    isIndexing: false,
    progress: null,
    settleEpoch: 0,
  };
  private settledForCurrentRun = false;
  private readonly indexingListeners = new Set<() => void>();
  private readonly unsubscribe: Array<() => void> = [];
  private readonly treeFlights = new Map<string, Promise<Uint8Array>>();
  private revisionFlight: Promise<VaultRevisionPayload> | null = null;

  constructor(
    private readonly endpoints: EndpointTables,
    events?: Pick<EventBus, "on">,
  ) {
    if (!events) return;
    this.unsubscribe.push(
      events.on("vault:indexing-progress", (payload) => {
        if (payload.total <= 0) return;
        const complete =
          payload.indexed >= payload.total || payload.percentage >= 100;
        if (complete) {
          // Terminal progress settles an active run; with no active run it
          // re-arms the dedupe so the run's own `indexing-complete` (which
          // follows terminal progress on a fast re-run) still settles.
          if (this.snapshot.isIndexing) {
            this.settledForCurrentRun = true;
            this.publish({
              isIndexing: false,
              progress: { ...payload },
              settleEpoch: this.snapshot.settleEpoch + 1,
            });
          } else {
            this.settledForCurrentRun = false;
            this.publish({
              isIndexing: false,
              progress: { ...payload },
              settleEpoch: this.snapshot.settleEpoch,
            });
          }
          return;
        }
        this.settledForCurrentRun = false;
        this.publish({
          isIndexing: true,
          progress: { ...payload },
          settleEpoch: this.snapshot.settleEpoch,
        });
      }),
      events.on("vault:indexing-complete", (payload) => {
        const prevProgress = this.snapshot.progress;
        const total =
          payload.total > 0 ? payload.total : (prevProgress?.total ?? 0);
        const progress: IndexingProgressPayload = {
          total,
          indexed:
            payload.total > 0
              ? payload.total
              : (prevProgress?.indexed ?? total),
          percentage: 100,
          phase: prevProgress?.phase ?? "",
        };
        if (!this.settledForCurrentRun) {
          this.settledForCurrentRun = true;
          this.publish({
            isIndexing: false,
            progress,
            settleEpoch: this.snapshot.settleEpoch + 1,
          });
        } else {
          this.publish({
            isIndexing: false,
            progress,
            settleEpoch: this.snapshot.settleEpoch,
          });
        }
      }),
      events.on("vault:reset", () => {
        this.settledForCurrentRun = false;
        // Reset fences in-flight tree/revision pulls from the superseded
        // vault/generation; later requests start fresh flights.
        this.treeFlights.clear();
        this.revisionFlight = null;
        // A reset bumps settleEpoch: surfaces that deferred work during
        // the superseded run retry against the new epoch.
        this.publish({
          isIndexing: false,
          progress: null,
          settleEpoch: this.snapshot.settleEpoch + 1,
        });
      }),
      events.on("vault:stage", (payload) => {
        if (payload.stage === "ready") this.sessionBootReady = true;
      }),
    );
  }

  /** Drop the `app.events` subscriptions; transport calls keep working. */
  dispose(): void {
    for (const off of this.unsubscribe.splice(0)) off();
    this.indexingListeners.clear();
    this.treeFlights.clear();
    this.revisionFlight = null;
  }

  /**
   * Replace the indexing snapshot and notify subscribers — but only when
   * something actually changed, so `indexingSnapshot` identity is stable
   * between changes (`useSyncExternalStore` contract).
   */
  private publish(next: VaultIndexingSnapshot): void {
    const prev = this.snapshot;
    if (
      prev.isIndexing === next.isIndexing &&
      prev.settleEpoch === next.settleEpoch &&
      progressEqual(prev.progress, next.progress)
    ) {
      return;
    }
    this.snapshot = next;
    for (const listener of Array.from(this.indexingListeners)) {
      try {
        listener();
      } catch (err) {
        console.error("[VaultClient] indexing listener failed:", err);
      }
    }
  }

  /**
   * Subscribe to indexing-snapshot changes. The listener runs on every
   * published change (progress reports included); settled consumers dedupe
   * on `indexingSnapshot.settleEpoch`.
   */
  subscribeIndexing(listener: () => void): () => void {
    this.indexingListeners.add(listener);
    return () => {
      this.indexingListeners.delete(listener);
    };
  }

  /** Active vault root, as seeded by the wiring layer; null pre-boot. */
  get vaultPath(): string | null {
    return this.sessionVaultPath;
  }

  /** Display name: an explicit session name wins, else the path basename. */
  get vaultName(): string | null {
    if (this.sessionVaultName) return this.sessionVaultName;
    if (!this.sessionVaultPath) return null;
    return basename(this.sessionVaultPath) || null;
  }

  /** True once the boot stage reported ready (or seeded as such). */
  get bootReady(): boolean {
    return this.sessionBootReady;
  }

  /** True while the last progress report was incomplete. */
  get isIndexing(): boolean {
    return this.snapshot.isIndexing;
  }

  /** Last indexing progress report; null before the first one / on reset. */
  get indexingProgress(): IndexingProgressPayload | null {
    const progress = this.snapshot.progress;
    return progress ? { ...progress } : null;
  }

  /** Immutable indexing snapshot; identity changes only on a published change. */
  get indexingSnapshot(): VaultIndexingSnapshot {
    return this.snapshot;
  }

  /** Session snapshot for consumers that read all three facts at once. */
  get sessionInfo(): Required<VaultSessionInfo> {
    return {
      vaultPath: this.vaultPath,
      vaultName: this.vaultName,
      bootReady: this.sessionBootReady,
    };
  }

  /**
   * Seed session facts from the boot result or a vault switch. Naming a
   * new `vaultPath` without a `vaultName` re-derives the name from the
   * new path instead of keeping the previous vault's name.
   */
  setSessionInfo(info: VaultSessionInfo): void {
    if ("vaultPath" in info) {
      const nextPath = info.vaultPath ?? null;
      if (nextPath !== this.sessionVaultPath) {
        this.treeFlights.clear();
        this.revisionFlight = null;
      }
      this.sessionVaultPath = nextPath;
      if (!("vaultName" in info)) this.sessionVaultName = null;
    }
    if ("vaultName" in info) {
      this.sessionVaultName = info.vaultName ?? null;
    }
    if (info.bootReady !== undefined) {
      this.sessionBootReady = info.bootReady;
    }
  }

  /** Current vault generation + revision; concurrent pulls share one flight. */
  getRevision(): Promise<VaultRevisionPayload> {
    if (this.revisionFlight) return this.revisionFlight;
    const flight = this.endpoints.queries
      .get_vault_revision()
      .then(expectSuccess);
    this.revisionFlight = flight;
    const clear = (): void => {
      if (this.revisionFlight === flight) this.revisionFlight = null;
    };
    flight.then(clear, clear);
    return flight;
  }

  /** Raw tree bytes; concurrent pulls for one sort order share a flight. */
  getTreeBytes(sortOrder?: VaultTreeSortOrder): Promise<Uint8Array> {
    const key = sortOrder ?? "";
    const existing = this.treeFlights.get(key);
    if (existing) return existing;
    const flight = this.endpoints.bulk
      .get_vault_tree(sortOrder === undefined ? undefined : { sortOrder })
      .then(expectSuccess);
    this.treeFlights.set(key, flight);
    const clear = (): void => {
      if (this.treeFlights.get(key) === flight) this.treeFlights.delete(key);
    };
    flight.then(clear, clear);
    return flight;
  }
}
