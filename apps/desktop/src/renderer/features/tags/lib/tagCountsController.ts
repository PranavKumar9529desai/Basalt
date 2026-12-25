/**
 * Native controller for the Tags pane counts pull (port of `useTagCounts`,
 * ADR-0139 / ADR-0151). Pull-on-visible-view through `directTransport`
 * with debounced invalidation, epoch fencing, hidden stale marking, and
 * single-flight pending replay. No React.
 */
import type { DirectTransport } from "@workspace/platform";
import { RunOnceScheduler } from "@workspace/utils";
import type { TagCountsAppLike, TagCountsLeafLike, TagEntry } from "../types";

const RELOAD_DEBOUNCE_MS = 100;

export interface TagCountsState {
  readonly counts: TagEntry[] | null;
  readonly loading: boolean;
  /** The displayed counts predate a change batch and no pull has run yet. */
  readonly stale: boolean;
  readonly error: string | null;
  /** Bumps on every successful pull; dependent reads key off it. */
  readonly revision: number;
  readonly visible: boolean;
}

export interface TagCountsControllerOptions {
  readonly app: TagCountsAppLike | null | undefined;
  readonly leaf?: TagCountsLeafLike | null;
  readonly transport?: DirectTransport;
  readonly onChange: () => void;
}

function normalizeUnsubscribe(result: unknown): () => void {
  if (!result) return () => {};
  if (typeof result === "function") return result as () => void;
  if (
    typeof result === "object" &&
    "dispose" in result &&
    typeof (result as { dispose: unknown }).dispose === "function"
  ) {
    return () => (result as { dispose(): void }).dispose();
  }
  return () => {};
}

export class TagCountsController {
  private readonly app: TagCountsAppLike | null;
  private readonly leaf: TagCountsLeafLike | null;
  private readonly transport: DirectTransport | undefined;
  private readonly onChange: () => void;
  private readonly scheduler: RunOnceScheduler;
  private readonly unsubscribers: Array<() => void> = [];

  private visible: boolean;
  private counts: TagEntry[] | null = null;
  private loading = false;
  private stale = false;
  private error: string | null = null;
  private revision = 0;

  private staleFlag = false;
  private inFlight = false;
  private pending = false;
  private generation: number | null = null;
  private epoch = 0;
  private loaded = false;
  private started = false;
  private disposed = false;

  constructor(options: TagCountsControllerOptions) {
    this.app = options.app ?? null;
    this.leaf = options.leaf ?? null;
    this.transport = options.transport;
    this.onChange = options.onChange;
    this.visible = this.leaf ? this.leaf.isVisible() : true;
    this.scheduler = new RunOnceScheduler(
      () => this.pull(),
      RELOAD_DEBOUNCE_MS,
    );
  }

  start(): void {
    if (this.started || this.disposed) return;
    this.started = true;
    const app = this.app;
    if (app) {
      this.unsubscribers.push(
        app.events.on("vault:changed", (batch) => {
          const generationChanged =
            this.generation !== null &&
            batch.generation !== this.generation;
          this.generation = batch.generation;
          if (generationChanged) this.markStale(true);
          else if (
            batch.truncated ||
            batch.needsLinkRefresh ||
            batch.needsTreeRefresh
          ) {
            this.markStale(false);
          }
        }),
        app.events.on("vault:links-changed", () => this.markStale(false)),
        app.events.on("vault:structure-changed", () => this.markStale(false)),
        app.events.on("vault:reset", () => {
          this.generation = null;
          this.markStale(true);
        }),
        app.events.on("vault:revalidated", () => this.markStale(false)),
        app.events.on("vault:indexing-complete", () => this.markStale(false)),
      );
    }
    const leaf = this.leaf as
      | (TagCountsLeafLike & {
          onVisibilityChange?: (listener: () => void) => unknown;
          onDidChangeVisibility?: (listener: () => void) => unknown;
        })
      | null;
    const subscribeVisibility =
      leaf?.onVisibilityChange ?? leaf?.onDidChangeVisibility;
    if (this.leaf && typeof subscribeVisibility === "function") {
      this.unsubscribers.push(
        normalizeUnsubscribe(
          subscribeVisibility.call(this.leaf, () => {
            this.handleVisibilityChange();
          }),
        ),
      );
    }
    if (this.visible && this.app && (!this.loaded || this.staleFlag)) {
      this.loaded = true;
      this.staleFlag = false;
      this.stale = false;
      this.pull();
    }
  }

  getState(): TagCountsState {
    return {
      counts: this.counts,
      loading: this.loading,
      stale: this.stale,
      error: this.error,
      revision: this.revision,
      visible: this.visible,
    };
  }

  refresh(): void {
    if (this.disposed) return;
    if (!this.visible) {
      this.staleFlag = true;
      return;
    }
    this.staleFlag = false;
    this.stale = false;
    this.pull();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.epoch += 1;
    this.scheduler.cancel();
    for (const off of this.unsubscribers.splice(0)) off();
  }

  private notify(): void {
    if (!this.disposed) this.onChange();
  }

  private handleVisibilityChange(): void {
    if (this.disposed || !this.leaf) return;
    const nextVisible = this.leaf.isVisible();
    if (nextVisible === this.visible) return;
    this.visible = nextVisible;
    if (this.visible && this.app && (!this.loaded || this.staleFlag)) {
      this.loaded = true;
      this.staleFlag = false;
      this.stale = false;
      this.pull();
    } else {
      this.notify();
    }
  }

  private markStale(hard: boolean): void {
    if (this.disposed) return;
    if (hard) {
      this.epoch += 1;
      this.inFlight = false;
      this.pending = false;
    }
    this.staleFlag = true;
    if (!this.visible) {
      this.epoch += 1;
      this.inFlight = false;
      this.pending = false;
      return;
    }
    if (hard) this.counts = null;
    this.stale = true;
    this.notify();
    this.scheduler.schedule();
  }

  private pull(): void {
    if (this.disposed) return;
    const app = this.app;
    if (!app || !this.visible) return;
    if (this.inFlight) {
      this.pending = true;
      return;
    }
    const transport = this.transport;
    if (!transport) return;
    const epoch = this.epoch;
    this.inFlight = true;
    this.loading = true;
    this.notify();
    transport
      .send<TagEntry[]>("get_tag_counts")
      .then((outcome) => {
        if (!outcome.ok) {
          throw new Error(
            `get_tag_counts failed (${outcome.error.code}): ${outcome.error.message}`,
          );
        }
        return outcome.value;
      })
      .then((rows) => {
        if (this.disposed || epoch !== this.epoch) return;
        this.counts = rows;
        this.error = null;
        this.staleFlag = this.pending;
        this.stale = this.pending;
        this.revision += 1;
      })
      .catch((pullError: unknown) => {
        console.error("[tags] get_tag_counts failed:", pullError);
        if (!this.disposed && epoch === this.epoch) {
          this.error = "Could not load tags.";
        }
      })
      .finally(() => {
        if (this.disposed) return;
        if (epoch === this.epoch) {
          this.inFlight = false;
          this.loading = false;
          this.notify();
        }
        if (this.pending && epoch === this.epoch) {
          this.pending = false;
          this.pull();
        }
      });
  }
}

export function createTagCountsController(
  options: TagCountsControllerOptions,
): TagCountsController {
  return new TagCountsController(options);
}
