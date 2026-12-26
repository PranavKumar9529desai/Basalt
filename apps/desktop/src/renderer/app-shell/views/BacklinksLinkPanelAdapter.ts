/**
 * Native orchestration adapter shared by the app-shell Backlinks and
 * Outgoing Links views (ADR-0139 / ADR-0151). Composes the pure
 * `LinkPanelController` + `UnlinkedMentionController` from the vault
 * feature with the exact endpoint-table queries and active-note source the
 * legacy shared hooks used. No React.
 */
import { expectSuccess } from "@workspace/platform";
import type {
  BacklinkEntry,
  OutgoingLinkEntry,
  OutgoingUnlinkedMatch,
} from "../../features/vault/types";
import {
  LinkPanelController,
  UnlinkedMentionController,
  type LinkPanelAppLike,
  type LinkPanelLeafLike,
} from "./BacklinksPanelCore";
import { getAppRuntime } from "../../shared/actions/appRuntimeRef";

export interface DockLinkPanelState<T, M = T> {
  readonly rows: T[];
  readonly loading: boolean;
  readonly loadError: boolean;
  readonly targetPath: string | null;
  readonly unlinkedMentions: M[];
  readonly unlinkedExpanded: boolean;
}

export interface DockLinkPanelOptions<T, M = T> {
  readonly app: LinkPanelAppLike;
  readonly leaf?: LinkPanelLeafLike | null;
  readonly emptyRows: T[];
  readonly query: (app: LinkPanelAppLike, path: string) => Promise<T[]>;
  readonly fetchMentions: (
    app: LinkPanelAppLike,
    path: string,
  ) => Promise<M[]>;
  readonly resetUnlinkedOnTargetChange?: boolean;
  readonly onError?: (error: unknown) => void;
  readonly onStateChange: (state: DockLinkPanelState<T, M>) => void;
}

/** Resolve the hub passed by the registry, falling back to the boot runtime. */
export function resolveDockPanelApp(app: unknown): LinkPanelAppLike | null {
  const candidate = app ?? getAppRuntime()?.app ?? null;
  return candidate as LinkPanelAppLike | null;
}

/**
 * Active note path: the workspace's most recent navigation leaf, matching
 * the legacy `useActiveNote` hook. Hidden docks receive null.
 */
export function resolveDockActivePath(
  app: LinkPanelAppLike | null,
): string | null {
  const runtime = getAppRuntime();
  if (runtime) {
    return runtime.workspace.getActiveNote()?.path ?? null;
  }
  const workspace = (
    app as {
      workspace?: { getActiveNote?: () => { path: string } | null } | null;
    } | null
  )?.workspace;
  return workspace?.getActiveNote?.()?.path ?? null;
}

/** Endpoint-table reads behind the native link panels. */
export const dockPanelQueries = Object.freeze({
  getBacklinks: (app: LinkPanelAppLike, path: string) =>
    app.endpoints.queries
      .get_metadata_bundle({ path })
      .then(expectSuccess)
      .then((bundle): BacklinkEntry[] => bundle.backlinks),
  getUnlinkedMentions: (app: LinkPanelAppLike, path: string) =>
    app.endpoints.queries
      .get_unlinked_mentions({ path })
      .then(expectSuccess),
  getOutgoingLinks: (app: LinkPanelAppLike, path: string) =>
    app.endpoints.queries
      .get_outgoing_links({ path })
      .then(expectSuccess) as Promise<OutgoingLinkEntry[]>,
  getOutgoingUnlinkedMentions: (app: LinkPanelAppLike, path: string) =>
    app.endpoints.queries
      .get_outgoing_unlinked_mentions({ path })
      .then(expectSuccess) as Promise<OutgoingUnlinkedMatch[]>,
});

/**
 * Imperative equivalent of `useLinkPanelCore` + `useUnlinkedMentionScan`:
 * path pull with pin freeze and visibility gating, plus the lazy mention
 * scan and local accordion state. Re-entrant change notifications are
 * batched into one sync loop.
 */
export class DockLinkPanel<T, M = T> {
  private readonly core: LinkPanelController<T>;
  private readonly mentions: UnlinkedMentionController<M>;
  private readonly options: DockLinkPanelOptions<T, M>;
  private readonly resetUnlinkedOnTargetChange: boolean;
  private unlinkedExpanded = false;
  private targetInitialized = false;
  private lastTarget: string | null = null;
  private syncing = false;
  private dirty = false;
  private disposed = false;

  constructor(options: DockLinkPanelOptions<T, M>) {
    this.options = options;
    this.resetUnlinkedOnTargetChange =
      options.resetUnlinkedOnTargetChange ?? false;
    this.core = new LinkPanelController<T>({
      app: options.app,
      leaf: options.leaf,
      emptyRows: options.emptyRows,
      query: options.query,
      getActivePath: () => resolveDockActivePath(options.app),
      onChange: () => this.scheduleSync(),
    });
    this.mentions = new UnlinkedMentionController<M>({
      app: options.app,
      fetchMentions: options.fetchMentions,
      onChange: () => this.scheduleSync(),
      onError: options.onError,
    });
  }

  start(): void {
    if (this.disposed) return;
    this.core.start();
    this.scheduleSync();
  }

  getState(): DockLinkPanelState<T, M> {
    const core = this.core.getState();
    return {
      rows: core.rows,
      loading: core.loading,
      loadError: core.loadError,
      targetPath: core.targetPath,
      unlinkedMentions: this.mentions.getMentions(),
      unlinkedExpanded: this.unlinkedExpanded,
    };
  }

  toggleUnlinked(): void {
    if (this.disposed) return;
    this.unlinkedExpanded = !this.unlinkedExpanded;
    this.scheduleSync();
  }

  setMentions(next: M[]): void {
    if (this.disposed) return;
    this.mentions.setMentions(next);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.mentions.dispose();
    this.core.dispose();
  }

  private scheduleSync(): void {
    if (this.disposed) return;
    if (this.syncing) {
      this.dirty = true;
      return;
    }
    this.syncing = true;
    try {
      do {
        this.dirty = false;
        this.syncOnce();
      } while (this.dirty && !this.disposed);
    } finally {
      this.syncing = false;
    }
  }

  private syncOnce(): void {
    const core = this.core.getState();
    const target = core.targetPath;
    if (
      this.resetUnlinkedOnTargetChange &&
      this.targetInitialized &&
      target !== this.lastTarget
    ) {
      this.unlinkedExpanded = false;
    }
    this.targetInitialized = true;
    this.lastTarget = target;
    this.mentions.update({
      enabled: core.visible && this.unlinkedExpanded,
      targetPath: target,
      revision: core.revision,
    });
    if (this.disposed) return;
    this.options.onStateChange(this.getState());
  }
}
