/**
 * Pure link-panel controller shared by the native Backlinks and Outgoing
 * Links dock views (ADR-0139 / ADR-0151). Owns pin freezing, visibility-gated
 * pulls on the hub endpoint tables, targeted invalidation, and the lazy
 * unlinked-mention scan without React.
 */
import type { AppEventMap } from "@workspace/app-api";
import type { EndpointTables } from "@workspace/platform";
import { createSeqGuard, type SeqGuard } from "@workspace/utils/pure";

export interface LinkPanelEventsLike {
  on<K extends keyof LinkPanelEventMap>(
    topic: K,
    listener: (payload: LinkPanelEventMap[K]) => void,
  ): () => void;
}

type LinkPanelEventMap = Pick<
  AppEventMap,
  | "vault:changed"
  | "vault:reset"
  | "vault:revalidated"
  | "vault:indexing-complete"
  | "workspace:active-note-changed"
  | "workspace:layout-changed"
>;

export interface LinkPanelAppLike {
  readonly endpoints: EndpointTables;
  readonly events: LinkPanelEventsLike;
  readonly workspace?: {
    getActiveNote?: () => { path: string; name: string } | null;
  } | null;
}

export interface LinkPanelLeafLike {
  readonly pinned?: boolean;
  isVisible?: () => boolean;
  onDidChangeVisibility?: (
    listener: () => void,
  ) => { dispose(): void } | (() => void);
  onDidChangeState?: (
    listener: () => void,
  ) => { dispose(): void } | (() => void);
}

export interface LinkPanelState<T> {
  readonly rows: T[];
  readonly loading: boolean;
  readonly loadError: boolean;
  readonly targetPath: string | null;
  readonly visible: boolean;
  readonly revision: number;
}

export interface LinkPanelControllerOptions<T> {
  readonly app: LinkPanelAppLike;
  readonly leaf?: LinkPanelLeafLike | null;
  readonly emptyRows: T[];
  readonly query: (app: LinkPanelAppLike, path: string) => Promise<T[]>;
  readonly getActivePath?: () => string | null;
  readonly onChange: () => void;
}

function normalizeUnsubscribe(
  result: { dispose(): void } | (() => void),
): () => void {
  return typeof result === "function" ? result : () => result.dispose();
}

function readActivePathFromApp(app: LinkPanelAppLike): string | null {
  return app.workspace?.getActiveNote?.()?.path ?? null;
}

/**
 * Pull-on-visible-view core for one path-keyed link derivation, with
 * ADR-043 pin freeze. Mirrors the contract of `useLinkPanelCore` for the
 * native view lifecycle.
 */
export class LinkPanelController<T> {
  private readonly app: LinkPanelAppLike;
  private readonly leaf: LinkPanelLeafLike | null;
  private readonly emptyRows: T[];
  private readonly query: (app: LinkPanelAppLike, path: string) => Promise<T[]>;
  private readonly getActivePath: () => string | null;
  private readonly onChange: () => void;
  private readonly unsubscribers: Array<() => void> = [];

  private visible: boolean;
  private pinned: boolean;
  private previousPinned = false;
  private livePath: string | null = null;
  private frozen: { path: string | null; rows: T[] } | null = null;
  private awaitingCapture = false;
  private cache: { path: string; value: T[] } | null = null;
  private status: { path: string | null; loading: boolean; failed: boolean } = {
    path: null,
    loading: false,
    failed: false,
  };
  private generation: number | null = null;
  private staleEpoch = 0;
  private epoch = 0;
  private attemptKey: string | null = null;
  private revision = 0;
  private disposed = false;

  constructor(options: LinkPanelControllerOptions<T>) {
    this.app = options.app;
    this.leaf = options.leaf ?? null;
    this.emptyRows = options.emptyRows;
    this.query = options.query;
    this.getActivePath =
      options.getActivePath ?? (() => readActivePathFromApp(this.app));
    this.onChange = options.onChange;
    this.visible = this.leaf?.isVisible?.() ?? true;
    this.pinned = Boolean(this.leaf?.pinned);
    this.subscribe();
  }

  start(): void {
    if (this.disposed) return;
    this.livePath = this.visible ? this.getActivePath() : null;
    this.recompute();
  }

  getState(): LinkPanelState<T> {
    const queryTarget = this.computeQueryTarget();
    const liveLoaded =
      this.cache !== null &&
      queryTarget !== null &&
      this.cache.path === queryTarget;
    const liveRows = liveLoaded ? this.cache!.value : this.emptyRows;
    const shownFrozen = this.pinned ? this.frozen : null;
    const rows = shownFrozen?.rows ?? liveRows;
    const settleCaptured = Boolean(shownFrozen && !this.awaitingCapture);
    const loading = settleCaptured
      ? false
      : this.status.path === queryTarget && this.status.loading;
    const loadError = settleCaptured
      ? false
      : this.status.path === queryTarget && this.status.failed;
    return {
      rows,
      loading,
      loadError,
      targetPath: shownFrozen ? shownFrozen.path : this.livePath,
      visible: this.visible,
      revision: this.revision,
    };
  }

  setVisible(nextVisible: boolean): void {
    if (this.disposed || nextVisible === this.visible) return;
    this.visible = nextVisible;
    this.livePath = this.visible ? this.getActivePath() : null;
    this.recompute();
  }

  refresh(): void {
    if (this.disposed) return;
    this.recompute();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const off of this.unsubscribers.splice(0)) off();
  }

  private subscribe(): void {
    const { events } = this.app;
    this.unsubscribers.push(
      events.on("vault:changed", (batch) => {
        const generationChanged =
          this.generation !== null && batch.generation !== this.generation;
        this.generation = batch.generation;
        if (generationChanged) this.invalidate(true);
        else if (batch.truncated || batch.needsLinkRefresh) {
          this.invalidate(false);
        }
      }),
      events.on("vault:reset", () => {
        this.generation = null;
        this.invalidate(true);
      }),
      events.on("vault:revalidated", () => this.invalidate(false)),
      events.on("vault:indexing-complete", () => this.invalidate(false)),
      events.on("workspace:active-note-changed", () => {
        if (!this.visible) return;
        const next = this.getActivePath();
        if (next === this.livePath) return;
        this.livePath = next;
        this.recompute();
      }),
    );
    if (this.leaf?.onDidChangeVisibility) {
      const off = normalizeUnsubscribe(
        this.leaf.onDidChangeVisibility(() => {
          if (!this.disposed) this.setVisible(this.leaf?.isVisible?.() ?? true);
        }),
      );
      this.unsubscribers.push(off);
    }
    if (this.leaf?.onDidChangeState) {
      const off = normalizeUnsubscribe(
        this.leaf.onDidChangeState(() => {
          if (this.disposed) return;
          const nextPinned = Boolean(this.leaf?.pinned);
          if (nextPinned === this.pinned) return;
          this.recompute();
        }),
      );
      this.unsubscribers.push(off);
    }
  }

  private invalidate(hard: boolean): void {
    if (this.disposed) return;
    if (hard) {
      this.epoch += 1;
      this.attemptKey = null;
      this.cache = null;
      this.status = { path: null, loading: false, failed: false };
    }
    if (!this.visible) {
      this.epoch += 1;
      this.attemptKey = null;
      return;
    }
    this.staleEpoch += 1;
    this.recompute();
  }

  private computeQueryTarget(): string | null {
    if (!this.pinned) return this.livePath;
    if (this.frozen && !this.awaitingCapture) return null;
    if (this.frozen) return this.frozen.path;
    return this.livePath;
  }

  private captureFrozenIfLoaded(): void {
    if (!this.pinned || !this.awaitingCapture || !this.frozen) return;
    if (this.cache && this.cache.path === this.frozen.path) {
      this.frozen = { path: this.frozen.path, rows: this.cache.value };
      this.awaitingCapture = false;
    }
  }

  private recompute(): void {
    if (this.disposed) return;
    const nextPinned = Boolean(this.leaf?.pinned);
    const wasPinned = this.previousPinned;
    this.previousPinned = nextPinned;
    if (this.visible) this.livePath = this.getActivePath();
    else this.livePath = null;
    this.pinned = nextPinned;

    if (nextPinned && !wasPinned) {
      const liveLoaded =
        this.cache !== null &&
        this.livePath !== null &&
        this.cache.path === this.livePath;
      this.awaitingCapture = !liveLoaded;
      this.frozen = {
        path: this.livePath,
        rows: liveLoaded ? this.cache!.value : this.emptyRows,
      };
    } else if (!nextPinned) {
      this.awaitingCapture = false;
      this.frozen = null;
    } else {
      this.captureFrozenIfLoaded();
    }

    this.notify();
    this.maybePull();
  }

  private notify(): void {
    if (this.disposed) return;
    this.onChange();
  }

  private maybePull(): void {
    const target = this.computeQueryTarget();
    if (!this.visible || !target || target.startsWith("view://")) return;
    const key = `${this.epoch}:${target}:${this.staleEpoch}`;
    if (this.attemptKey === key) return;
    this.attemptKey = key;
    this.status = { path: target, loading: true, failed: false };
    this.notify();
    this.query(this.app, target).then(
      (value) => {
        if (this.disposed || this.attemptKey !== key) return;
        this.cache = { path: target, value };
        this.status = { path: target, loading: false, failed: false };
        this.revision += 1;
        this.captureFrozenIfLoaded();
        this.notify();
      },
      (error: unknown) => {
        console.error(
          `[LinkPanel] pull failed for ${target}:`,
          error,
        );
        if (this.disposed || this.attemptKey !== key) return;
        this.status = { path: target, loading: false, failed: true };
        this.notify();
      },
    );
  }
}

export function createLinkPanelController<T>(
  options: LinkPanelControllerOptions<T>,
): LinkPanelController<T> {
  return new LinkPanelController(options);
}

export interface MentionScanUpdate {
  readonly enabled: boolean;
  readonly targetPath: string | null;
  readonly revision: number;
}

/**
 * Lazy unlinked-mention scan shared by both link panels: clears on target
 * change, fetches only while enabled (expanded + visible), re-runs after each
 * fresh row pull, drops out-of-order responses through a seq guard, and
 * empties on failure.
 */
export class UnlinkedMentionController<T> {
  private readonly app: LinkPanelAppLike;
  private readonly fetchMentions: (
    app: LinkPanelAppLike,
    path: string,
  ) => Promise<T[]>;
  private readonly onChange: () => void;
  private readonly onError?: (error: unknown) => void;
  private readonly guard: SeqGuard = createSeqGuard();
  private mentions: T[] = [];
  private targetPath: string | null = null;
  private lastKey: string | null = null;
  private disposed = false;

  constructor(options: {
    app: LinkPanelAppLike;
    fetchMentions: (app: LinkPanelAppLike, path: string) => Promise<T[]>;
    onChange: () => void;
    onError?: (error: unknown) => void;
  }) {
    this.app = options.app;
    this.fetchMentions = options.fetchMentions;
    this.onChange = options.onChange;
    this.onError = options.onError;
  }

  getMentions(): T[] {
    return this.mentions;
  }

  update(next: MentionScanUpdate): void {
    if (this.disposed) return;
    const targetChanged = next.targetPath !== this.targetPath;
    const key = `${next.enabled}:${next.targetPath ?? ""}:${next.revision}`;
    if (!targetChanged && key === this.lastKey) return;
    this.lastKey = key;
    this.guard.invalidate();
    if (targetChanged) {
      this.targetPath = next.targetPath;
      this.mentions = [];
      this.onChange();
    }
    if (
      !next.enabled ||
      !next.targetPath ||
      next.targetPath.startsWith("view://")
    ) {
      return;
    }
    const ticket = this.guard.next();
    const target = next.targetPath;
    this.fetchMentions(this.app, target).then(
      (fresh) => {
        if (this.disposed || !this.guard.isCurrent(ticket)) return;
        this.mentions = fresh;
        this.onChange();
      },
      (error: unknown) => {
        this.onError?.(error);
        if (this.disposed || !this.guard.isCurrent(ticket)) return;
        this.mentions = [];
        this.onChange();
      },
    );
  }

  setMentions(next: T[]): void {
    if (this.disposed) return;
    this.mentions = next;
    this.onChange();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.guard.invalidate();
  }
}
