import type {
  BasaltView,
  ViewMountContext,
  ViewStateUpdateMeta,
} from "@workspace/app-api";

/**
 * Wrap an async-loaded `BasaltView` implementation behind a synchronous
 * factory so heavy view chunks stay out of the boot closure while `ViewHost`
 * keeps its single synchronous `createView(ctx)` seam.
 */
export function createLazyBasaltView(
  type: string,
  load: () => Promise<BasaltView>,
): BasaltView {
  let inner: BasaltView | null = null;
  let containerEl: HTMLElement | null = null;
  let ctx: ViewMountContext | null = null;
  let latestState: unknown;
  let hasState = false;
  let latestMeta: ViewStateUpdateMeta | undefined;
  let visible = true;
  let loading = false;
  let disposed = false;

  const ensure = (): void => {
    if (inner || loading || disposed || !containerEl || !ctx) return;
    loading = true;
    const mountEl = containerEl;
    const mountCtx = ctx;
    void load().then(
      (view) => {
        loading = false;
        if (disposed || !containerEl || !ctx) {
          view.dispose();
          return;
        }
        inner = view;
        view.mount(mountEl, mountCtx);
        if (!visible) view.onHide?.();
        if (hasState) view.updateState?.(latestState, latestMeta);
      },
      (error: unknown) => {
        loading = false;
        console.error(`[lazyView] failed to load ${type}:`, error);
      },
    );
  };

  return {
    type,
    mount(el: HTMLElement, mountCtx: ViewMountContext): void {
      if (disposed) return;
      containerEl = el;
      ctx = mountCtx;
      ensure();
    },
    updateState(state: unknown, meta?: ViewStateUpdateMeta): void {
      latestState = state;
      latestMeta = meta;
      hasState = true;
      inner?.updateState?.(state, meta);
    },
    onShow(): void {
      visible = true;
      inner?.onShow?.();
    },
    onHide(): void {
      visible = false;
      inner?.onHide?.();
    },
    getViewState(): unknown {
      return inner?.getViewState?.();
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      inner?.dispose();
      inner = null;
      containerEl = null;
      ctx = null;
    },
  };
}
