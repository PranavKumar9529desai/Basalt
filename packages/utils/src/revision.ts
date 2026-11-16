import type { IDisposable } from "./disposable";
import { Emitter, type Event } from "./event";

/**
 * Per-key monotonic revision counters with a coalesced change event.
 *
 * A view that derives data from a shared cache reads `revision(key)` before
 * loading and compares it afterwards; a mismatch means the data moved during
 * the request and the load runs once more (see `ConvergingQueries`).
 *
 * `bump` advances counters synchronously and notifies listeners once per
 * microtask with the union of the keys bumped in that turn, so a burst of
 * writes costs one notification.
 */
export class RevisionStore<K extends string = string> implements IDisposable {
  private readonly _revisions = new Map<K, number>();
  private readonly _keys: readonly K[];
  private readonly _onDidChange = new Emitter<readonly K[]>();
  private _pending: Set<K> | null = null;
  private _scheduled = false;
  private _snapshot: Readonly<Record<K, number>> | null = null;
  private _disposed = false;

  constructor(keys: readonly K[]) {
    this._keys = [...keys];
    for (const key of this._keys) {
      this._revisions.set(key, 0);
    }
  }

  get isDisposed(): boolean {
    return this._disposed;
  }

  get onDidChange(): Event<readonly K[]> {
    return this._onDidChange.event;
  }

  /** Current revision of `key`; 0 before the first bump. */
  revision(key: K): number {
    return this._revisions.get(key) ?? 0;
  }

  /** True while a notification is queued for the current microtask. */
  get isNotificationPending(): boolean {
    return this._scheduled;
  }

  /**
   * Advance every given key's revision and queue one notification for the
   * union of keys touched in this microtask. Unknown keys are ignored so a
   * stale caller cannot grow the key space.
   */
  bump(...keys: readonly K[]): void {
    if (this._disposed) return;

    let changed = false;
    for (const key of keys) {
      if (!this._revisions.has(key)) continue;
      this._revisions.set(key, this.revision(key) + 1);
      changed = true;
    }
    if (!changed) return;

    this._snapshot = null;
    this._pending ??= new Set<K>();
    for (const key of keys) {
      if (this._revisions.has(key)) this._pending.add(key);
    }
    this._schedule();
  }

  /** Advance every known key (vault switch, session reset). */
  bumpAll(): void {
    this.bump(...this._keys);
  }

  /**
   * Stable `{key: revision}` view. The same object reference is returned until
   * the next bump, so it is safe as a `useSyncExternalStore` snapshot.
   */
  snapshot(): Readonly<Record<K, number>> {
    if (this._snapshot) return this._snapshot;
    const out = Object.create(null) as Record<K, number>;
    for (const key of this._keys) {
      out[key] = this.revision(key);
    }
    this._snapshot = out;
    return out;
  }

  /** Zero every revision and notify all keys (new vault generation). */
  reset(): void {
    if (this._disposed) return;
    for (const key of this._keys) {
      this._revisions.set(key, 0);
    }
    this._snapshot = null;
    this._pending = new Set<K>(this._keys);
    this._schedule();
  }

  dispose(): void {
    this._disposed = true;
    this._pending = null;
    this._onDidChange.dispose();
  }

  private _schedule(): void {
    if (this._scheduled) return;
    this._scheduled = true;
    queueMicrotask(() => {
      this._scheduled = false;
      const pending = this._pending;
      this._pending = null;
      if (this._disposed || !pending || pending.size === 0) return;
      this._onDidChange.fire([...pending]);
    });
  }
}
