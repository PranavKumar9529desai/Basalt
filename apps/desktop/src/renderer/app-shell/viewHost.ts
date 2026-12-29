import {
  isNativeViewDescriptor,
  type AppHub,
  type BasaltView,
  type ViewMountContext,
  type ViewStateUpdateMeta,
  type WorkspaceLeafHandle,
} from "@workspace/app-api";
import { DisposableStore, type IDisposable } from "@workspace/utils/pure";

export type ViewHostUnavailableReason =
  | "unregistered"
  | "missing-factory"
  | "mount-error";

export interface ViewHostWorkspaceLike {
  getAllLeaves(): readonly WorkspaceLeafHandle[];
  getLeafById(id: string): WorkspaceLeafHandle | null;
}

export interface ViewHostOptions {
  readonly app: AppHub;
  readonly workspace: ViewHostWorkspaceLike;
  /** Optional filter limiting which view types this host manages. */
  readonly shouldManage?: (viewType: string) => boolean;
  readonly createUnavailableView?: (
    viewType: string,
    reason: ViewHostUnavailableReason,
  ) => BasaltView;
}

type DisposeReason =
  | "close"
  | "type-change"
  | "dispose"
  | "replace-fallback"
  | "idle-shed";

interface MountedLeafRecord {
  readonly leafId: string;
  leaf: WorkspaceLeafHandle;
  readonly viewType: string;
  readonly view: BasaltView;
  readonly containerEl: HTMLElement;
  readonly disposables: DisposableStore;
  readonly providerDisposables: DisposableStore;
  readonly isFallback: boolean;
  visible: boolean;
  shedTimer: ReturnType<typeof setTimeout> | null;
  lastPath: string;
  lastStateVersion: number | undefined;
  lastNavigationVersion: number | undefined;
  lastStateRef: Record<string, unknown>;
  disposed: boolean;
}

function readLeafPath(state: Record<string, unknown>): string {
  return typeof state.path === "string" ? state.path : "";
}

function isLeafVisible(leaf: WorkspaceLeafHandle): boolean {
  return typeof leaf.isVisible === "function" ? leaf.isVisible() : true;
}

function addUnsubscribe(
  store: DisposableStore,
  handle: { dispose(): void } | (() => void) | undefined,
): void {
  if (!handle) return;
  store.add(typeof handle === "function" ? handle : () => handle.dispose());
}

function runIsolated(label: string, fn: () => void): void {
  try {
    fn();
  } catch (error) {
    console.error(`[ViewHost] ${label}:`, error);
  }
}

function clearHostContainer(containerEl: HTMLElement): void {
  containerEl.replaceChildren();
  delete containerEl.dataset.viewHostLeafId;
  delete containerEl.dataset.viewHostType;
}

function defaultUnavailableView(
  viewType: string,
  reason: ViewHostUnavailableReason,
): BasaltView {
  let rootEl: HTMLElement | null = null;
  const label = `View unavailable: ${viewType}`;
  return {
    type: viewType,
    mount(containerEl: HTMLElement): void {
      const el = document.createElement("div");
      el.className = "workspace-view-unavailable sat-type-compact";
      el.dataset.viewUnavailableReason = reason;
      el.textContent = label;
      containerEl.replaceChildren(el);
      rootEl = el;
    },
    dispose(): void {
      rootEl?.remove();
      rootEl = null;
    },
  };
}

/**
 * Imperative lifecycle owner for leaf-mounted `BasaltView` instances.
 *
 * Mounts each view lazily on first visibility keyed by stable `leaf.id`,
 * preserves identity across tab hides and pane moves, delivers state and
 * navigation updates explicitly, registers passive view-state providers on
 * `app.viewStates`, and disposes cleanly on close or view-type switch.
 */
export class ViewHost {
  private readonly app: AppHub;
  private readonly workspace: ViewHostWorkspaceLike;
  private readonly shouldManage: ((viewType: string) => boolean) | undefined;
  private readonly createUnavailableView: (
    viewType: string,
    reason: ViewHostUnavailableReason,
  ) => BasaltView;
  private readonly hostDisposables = new DisposableStore();
  private readonly records = new Map<string, MountedLeafRecord>();
  private readonly leafWatchers = new Map<
    string,
    { leaf: WorkspaceLeafHandle; store: DisposableStore }
  >();
  private disposed = false;

  constructor(options: ViewHostOptions) {
    this.app = options.app;
    this.workspace = options.workspace;
    this.shouldManage = options.shouldManage;
    this.createUnavailableView = options.createUnavailableView ?? defaultUnavailableView;

    this.hostDisposables.add(this.app.events.on("workspace:leaves-changed", () => this.sync()));
    this.hostDisposables.add(this.app.events.on("workspace:layout-changed", () => this.sync()));
    this.hostDisposables.add(this.app.events.on("workspace:active-leaf-changed", () => this.sync()));
    this.hostDisposables.add(
      this.app.views.onDidChange(() => {
        if (this.shouldManage) {
          this.sync();
        } else {
          this.syncFallbackViews();
        }
      }),
    );
    this.sync();
  }

  get mountedCount(): number {
    return this.records.size;
  }

  isMounted(leafId: string): boolean {
    return this.records.has(leafId);
  }

  getMountedView(leafId: string): BasaltView | undefined {
    return this.records.get(leafId)?.view;
  }

  getMountedLeafIds(): string[] {
    return [...this.records.keys()];
  }

  /** Reconcile mounted views and leaf listeners against live workspace leaves. */
  sync(): void {
    if (this.disposed) return;
    const liveIds = new Set<string>();
    for (const leaf of this.workspace.getAllLeaves()) {
      liveIds.add(leaf.id);
      this.ensureLeafWatcher(leaf);
      this.syncLeaf(leaf, true);
    }
    for (const [leafId, record] of Array.from(this.records)) {
      if (!liveIds.has(leafId)) this.disposeRecord(record, "close");
    }
    for (const [leafId, watcher] of Array.from(this.leafWatchers)) {
      if (!liveIds.has(leafId)) {
        this.leafWatchers.delete(leafId);
        watcher.store.dispose();
      }
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const watcher of this.leafWatchers.values()) watcher.store.dispose();
    this.leafWatchers.clear();
    for (const record of Array.from(this.records.values())) {
      this.disposeRecord(record, "dispose");
    }
    this.hostDisposables.dispose();
  }

  private ensureLeafWatcher(leaf: WorkspaceLeafHandle): void {
    const existing = this.leafWatchers.get(leaf.id);
    if (existing?.leaf === leaf) return;
    if (existing) {
      existing.store.dispose();
      this.leafWatchers.delete(leaf.id);
    }
    const store = new DisposableStore();
    if (leaf.onDidChangeState) {
      addUnsubscribe(
        store,
        leaf.onDidChangeState(() => {
          if (!this.disposed) this.syncLeaf(leaf, false);
        }),
      );
    }
    const onVisibility = () => {
      if (!this.disposed) this.syncLeaf(leaf, true);
    };
    if (leaf.onDidBecomeVisible) addUnsubscribe(store, leaf.onDidBecomeVisible(onVisibility));
    if (leaf.onDidBecomeHidden) addUnsubscribe(store, leaf.onDidBecomeHidden(onVisibility));
    if (leaf.onDidChangeVisibility && !leaf.onDidBecomeVisible && !leaf.onDidBecomeHidden) {
      addUnsubscribe(store, leaf.onDidChangeVisibility(onVisibility));
    }
    this.leafWatchers.set(leaf.id, { leaf, store });
  }

  private syncLeaf(leaf: WorkspaceLeafHandle, checkVisibility: boolean): void {
    const record = this.records.get(leaf.id);
    if (this.shouldManage && !this.shouldManage(leaf.viewType)) {
      if (record) this.disposeRecord(record, "type-change");
      return;
    }
    const visible = isLeafVisible(leaf);
    if (!record) {
      if (visible) this.mountLeaf(leaf);
      return;
    }
    if (record.viewType !== leaf.viewType) {
      this.disposeRecord(record, "type-change");
      if (visible) this.mountLeaf(leaf);
      return;
    }
    record.leaf = leaf;
    this.deliverStateUpdateIfChanged(record, leaf);
    if (checkVisibility) this.syncRecordVisibility(record, visible);
  }

  private deliverStateUpdateIfChanged(
    record: MountedLeafRecord,
    leaf: WorkspaceLeafHandle,
  ): void {
    const nextStateVersion = leaf.stateVersion;
    const nextNavVersion = leaf.navigationVersion;
    const nextStateRef = leaf.state;
    const versionChanged =
      nextStateVersion !== undefined && nextStateVersion !== record.lastStateVersion;
    const navChanged =
      nextNavVersion !== undefined && nextNavVersion !== record.lastNavigationVersion;
    if (!versionChanged && !navChanged && nextStateRef === record.lastStateRef) return;

    const nextPath = readLeafPath(nextStateRef);
    if (record.lastPath && nextPath !== record.lastPath) {
      this.app.viewStates.harvestToPath(record.leafId, record.lastPath);
    }
    const meta: ViewStateUpdateMeta = {
      isNavigation:
        nextNavVersion !== undefined &&
        record.lastNavigationVersion !== undefined &&
        nextNavVersion !== record.lastNavigationVersion,
      navigationVersion: nextNavVersion,
      stateVersion: nextStateVersion,
    };
    record.lastPath = nextPath;
    record.lastStateVersion = nextStateVersion;
    record.lastNavigationVersion = nextNavVersion;
    record.lastStateRef = nextStateRef;
    runIsolated(`updateState failed for leaf ${record.leafId} (${record.viewType})`, () =>
      record.view.updateState?.(nextStateRef, meta),
    );
  }

  private syncRecordVisibility(record: MountedLeafRecord, nextVisible: boolean): void {
    if (nextVisible === record.visible || record.disposed) return;
    record.visible = nextVisible;
    if (nextVisible) {
      this.clearShedTimer(record);
      runIsolated(`onShow failed for leaf ${record.leafId} (${record.viewType})`, () =>
        record.view.onShow?.(),
      );
      return;
    }
    if (record.lastPath) {
      this.app.viewStates.harvestToPath(record.leafId, record.lastPath);
    }
    runIsolated(`onHide failed for leaf ${record.leafId} (${record.viewType})`, () =>
      record.view.onHide?.(),
    );
    this.scheduleIdleShed(record);
  }

  private clearShedTimer(record: MountedLeafRecord): void {
    if (record.shedTimer !== null) {
      clearTimeout(record.shedTimer);
      record.shedTimer = null;
    }
  }

  private scheduleIdleShed(record: MountedLeafRecord): void {
    this.clearShedTimer(record);
    if (this.disposed || record.disposed || record.visible || record.isFallback) return;
    const ttl = this.app.views.get(record.viewType)?.idleShedMs;
    if (typeof ttl !== "number" || !Number.isFinite(ttl) || ttl <= 0) return;
    record.shedTimer = setTimeout(() => {
      record.shedTimer = null;
      this.tryShedIdleRecord(record);
    }, ttl);
  }

  private tryShedIdleRecord(record: MountedLeafRecord): void {
    if (this.disposed || record.disposed || record.visible) return;
    const path = record.lastPath || readLeafPath(record.leaf.state);
    // Never shed a leaf with uncommitted edits or an unresolved conflict.
    if (path && this.app.documentAuthority?.isDirty?.(path)) return;
    const harvested = path
      ? this.app.viewStates.harvestToPath(record.leafId, path)
      : record.view.getViewState?.();
    this.disposeRecord(record, "idle-shed");
    if (harvested !== undefined && harvested !== null) {
      record.leaf.setViewState(
        { state: { ...record.leaf.state, viewState: harvested } },
        { pushHistory: false },
      );
    }
  }

  private syncFallbackViews(): void {
    if (this.disposed) return;
    for (const record of Array.from(this.records.values())) {
      if (!record.isFallback) continue;
      const descriptor = this.app.views.get(record.viewType);
      const canResolve = isNativeViewDescriptor(descriptor);
      if (!canResolve) continue;
      const leaf = this.workspace.getLeafById(record.leafId) ?? record.leaf;
      const visible = isLeafVisible(leaf);
      this.disposeRecord(record, "replace-fallback");
      if (visible) this.mountLeaf(leaf);
    }
  }

  private resolveView(
    viewType: string,
    ctx: ViewMountContext,
  ): { view: BasaltView; isFallback: boolean } {
    const descriptor = this.app.views.get(viewType);
    if (!descriptor) {
      return { view: this.createUnavailableView(viewType, "unregistered"), isFallback: true };
    }
    if (isNativeViewDescriptor(descriptor)) {
      return { view: descriptor.createView(ctx), isFallback: false };
    }
    return { view: this.createUnavailableView(viewType, "missing-factory"), isFallback: true };
  }

  private mountLeaf(leaf: WorkspaceLeafHandle): void {
    const disposables = new DisposableStore();
    const providerDisposables = new DisposableStore();
    let hasExplicitProvider = false;
    const containerEl = leaf.contentEl;
    const ctx: ViewMountContext = {
      app: this.app,
      leaf,
      disposables,
      registerViewStateProvider: (provider: { getViewState(): unknown }): IDisposable => {
        hasExplicitProvider = true;
        const remove = providerDisposables.add(
          this.app.viewStates.register(leaf.id, provider),
        );
        return { dispose: remove };
      },
    };

    let resolved: { view: BasaltView; isFallback: boolean };
    try {
      resolved = this.resolveView(leaf.viewType, ctx);
    } catch (error) {
      console.error(`[ViewHost] createView failed for leaf ${leaf.id} (${leaf.viewType}):`, error);
      providerDisposables.dispose();
      disposables.dispose();
      resolved = { view: this.createUnavailableView(leaf.viewType, "mount-error"), isFallback: true };
    }

    const record: MountedLeafRecord = {
      leafId: leaf.id,
      leaf,
      viewType: leaf.viewType,
      view: resolved.view,
      containerEl,
      disposables,
      providerDisposables,
      isFallback: resolved.isFallback,
      visible: false,
      shedTimer: null,
      lastPath: readLeafPath(leaf.state),
      lastStateVersion: leaf.stateVersion,
      lastNavigationVersion: leaf.navigationVersion,
      lastStateRef: leaf.state,
      disposed: false,
    };
    this.records.set(leaf.id, record);
    containerEl.dataset.viewHostLeafId = leaf.id;
    containerEl.dataset.viewHostType = leaf.viewType;

    try {
      resolved.view.mount(containerEl, ctx);
    } catch (error) {
      console.error(`[ViewHost] mount failed for leaf ${leaf.id} (${leaf.viewType}):`, error);
      this.records.delete(leaf.id);
      record.disposed = true;
      providerDisposables.dispose();
      disposables.dispose();
      clearHostContainer(containerEl);
      return;
    }

    if (!hasExplicitProvider && typeof resolved.view.getViewState === "function") {
      providerDisposables.add(
        this.app.viewStates.register(leaf.id, {
          getViewState: () => resolved.view.getViewState?.(),
        }),
      );
    }
    record.visible = true;
    runIsolated(`onShow failed for leaf ${leaf.id} (${leaf.viewType})`, () =>
      resolved.view.onShow?.(),
    );
  }

  private disposeRecord(record: MountedLeafRecord, reason: DisposeReason): void {
    if (record.disposed) return;
    record.disposed = true;
    this.clearShedTimer(record);
    this.records.delete(record.leafId);

    if (reason !== "replace-fallback" && reason !== "idle-shed") {
      const harvestPath =
        reason === "type-change"
          ? record.lastPath
          : record.lastPath || readLeafPath(record.leaf.state);
      if (harvestPath) this.app.viewStates.harvestToPath(record.leafId, harvestPath);
    }
    if (record.visible) {
      record.visible = false;
      runIsolated(`onHide failed during dispose for leaf ${record.leafId}`, () =>
        record.view.onHide?.(),
      );
    }
    record.providerDisposables.dispose();
    try {
      record.view.dispose();
    } catch (error) {
      console.error(
        `[ViewHost] dispose failed for leaf ${record.leafId} (${record.viewType}):`,
        error,
      );
    } finally {
      record.disposables.dispose();
      clearHostContainer(record.containerEl);
    }
  }
}
