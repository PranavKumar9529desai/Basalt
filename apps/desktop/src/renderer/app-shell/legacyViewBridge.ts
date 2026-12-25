import type {
  BasaltView,
  ResolvedViewDescriptor,
  ViewFactory,
  ViewMountContext,
  ViewStateUpdateMeta,
} from "@workspace/app-api";

/**
 * Temporary allowlisted compatibility bridge for legacy React views mounted
 * through the single host-owned React escape root (ADR-0149 / ADR-0151).
 *
 * Deletion target: Stage 4 (absent-module check once all first-party views
 * implement native `BasaltView` and only vendor islands remain).
 *
 * This module owns NO state and is NOT a service locator. It records the
 * explicit deletion ledger of legacy React view types allowed to mount
 * through the bridge while Stages 3–4 migrate them to native `BasaltView`.
 */

export interface LegacyViewLedgerEntry {
  readonly viewType: string;
  readonly target: "native-basalt-view" | "vendor-island" | "dev-only";
  readonly stage: "stage-3" | "stage-4";
}

export const LEGACY_VIEW_DELETION_LEDGER: readonly LegacyViewLedgerEntry[] = [
  { viewType: "editor-lens", target: "dev-only", stage: "stage-4" },
  { viewType: "file-explorer", target: "native-basalt-view", stage: "stage-3" },
  { viewType: "search", target: "native-basalt-view", stage: "stage-3" },
  { viewType: "bookmarks", target: "native-basalt-view", stage: "stage-3" },
  { viewType: "recent-files", target: "native-basalt-view", stage: "stage-3" },
  { viewType: "backlinks", target: "native-basalt-view", stage: "stage-3" },
  { viewType: "outgoing-links", target: "native-basalt-view", stage: "stage-3" },
  { viewType: "tags", target: "native-basalt-view", stage: "stage-3" },
  { viewType: "empty", target: "native-basalt-view", stage: "stage-3" },
  { viewType: "markdown", target: "native-basalt-view", stage: "stage-3" },
  { viewType: "graph", target: "native-basalt-view", stage: "stage-4" },
  { viewType: "canvas", target: "vendor-island", stage: "stage-4" },
  { viewType: "drawing", target: "vendor-island", stage: "stage-4" },
  { viewType: "asset", target: "native-basalt-view", stage: "stage-3" },
  { viewType: "folder", target: "native-basalt-view", stage: "stage-4" },
  { viewType: "base", target: "native-basalt-view", stage: "stage-4" },
  { viewType: "kanban", target: "native-basalt-view", stage: "stage-4" },
  { viewType: "daily-calendar", target: "native-basalt-view", stage: "stage-4" },
  { viewType: "calendar", target: "native-basalt-view", stage: "stage-4" },
] as const;

const ALLOWLIST = new Set<string>(
  LEGACY_VIEW_DELETION_LEDGER.map((entry) => entry.viewType),
);

/**
 * True if `viewType` is explicitly allowlisted to mount via the temporary
 * `LegacyViewBridge` (or is a plugin-contributed view carrying `pluginId`).
 */
export function isAllowlistedLegacyView(
  viewType: string,
  descriptor?: { pluginId?: string } | null,
): boolean {
  if (ALLOWLIST.has(viewType)) return true;
  return typeof descriptor?.pluginId === "string" && descriptor.pluginId.length > 0;
}

export function getLegacyViewAllowlist(): ReadonlySet<string> {
  return ALLOWLIST;
}

export function getLegacyViewDeletionLedger(): readonly LegacyViewLedgerEntry[] {
  return LEGACY_VIEW_DELETION_LEDGER;
}

/**
 * Host-supplied render port backed by the single React escape root.
 * Keeps `legacyViewBridge.ts` free of React imports while forwarding native
 * `BasaltView` lifecycle calls into legacy React view components.
 */
export interface LegacyViewRenderPort {
  mount(
    containerEl: HTMLElement,
    descriptor: ResolvedViewDescriptor,
    ctx: ViewMountContext,
    state: unknown,
  ): void;
  update?(
    containerEl: HTMLElement,
    descriptor: ResolvedViewDescriptor,
    ctx: ViewMountContext,
    state: unknown,
    meta?: ViewStateUpdateMeta,
  ): void;
  setVisible?(containerEl: HTMLElement, visible: boolean): void;
  unmount(containerEl: HTMLElement, leafId: string): void;
}

export interface LegacyBasaltViewOptions {
  getViewState?: () => unknown;
}

/**
 * Wrap an allowlisted legacy React view descriptor as a native `BasaltView`
 * delegating rendering to `renderPort`.
 */
export function createLegacyBasaltView(
  descriptor: ResolvedViewDescriptor,
  renderPort: LegacyViewRenderPort,
  options: LegacyBasaltViewOptions = {},
): BasaltView {
  if (!isAllowlistedLegacyView(descriptor.type, descriptor)) {
    throw new Error(`Legacy view not allowlisted: ${descriptor.type}`);
  }

  let mountedContainer: HTMLElement | null = null;
  let mountedCtx: ViewMountContext | null = null;
  let disposed = false;

  return {
    type: descriptor.type,
    mount(containerEl: HTMLElement, ctx: ViewMountContext): void {
      if (disposed) return;
      mountedContainer = containerEl;
      mountedCtx = ctx;
      containerEl.dataset.legacyViewBridge = "true";
      containerEl.dataset.viewType = descriptor.type;
      renderPort.mount(containerEl, descriptor, ctx, ctx.leaf.state);
    },
    updateState(state: unknown, meta?: ViewStateUpdateMeta): void {
      if (disposed || !mountedContainer || !mountedCtx) return;
      renderPort.update?.(mountedContainer, descriptor, mountedCtx, state, meta);
    },
    onShow(): void {
      if (disposed || !mountedContainer) return;
      mountedContainer.dataset.viewVisible = "true";
      renderPort.setVisible?.(mountedContainer, true);
    },
    onHide(): void {
      if (disposed || !mountedContainer) return;
      mountedContainer.dataset.viewVisible = "false";
      renderPort.setVisible?.(mountedContainer, false);
    },
    getViewState(): unknown {
      if (options.getViewState) return options.getViewState();
      return mountedCtx?.leaf.getViewState();
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      const containerEl = mountedContainer;
      const leafId = mountedCtx?.leaf.id ?? "";
      mountedContainer = null;
      mountedCtx = null;
      if (!containerEl) return;
      try {
        renderPort.unmount(containerEl, leafId);
      } finally {
        delete containerEl.dataset.legacyViewBridge;
        delete containerEl.dataset.viewVisible;
      }
    },
  };
}

/** Build a native `ViewFactory` adapting one allowlisted legacy descriptor. */
export function createLegacyViewFactory(
  descriptor: ResolvedViewDescriptor,
  renderPort: LegacyViewRenderPort,
): ViewFactory {
  return () => createLegacyBasaltView(descriptor, renderPort);
}

/**
 * Create a `ViewHost` legacy adapter bound to a host `LegacyViewRenderPort`.
 * Returns `null` for view types outside the explicit allowlist or lacking a
 * legacy `component`.
 */
export function createLegacyViewAdapter(
  renderPort: LegacyViewRenderPort,
): (descriptor: ResolvedViewDescriptor, ctx: ViewMountContext) => BasaltView | null {
  return (descriptor) => {
    if (!descriptor.component) return null;
    if (!isAllowlistedLegacyView(descriptor.type, descriptor)) return null;
    return createLegacyBasaltView(descriptor, renderPort);
  };
}
