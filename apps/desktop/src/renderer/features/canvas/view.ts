import "./styles/canvas.css";
import type {
  BasaltView,
  ViewMountContext,
  ViewStateProvider,
  ViewStateUpdateMeta,
} from "@workspace/app-api";
import { mountCanvasController, type CanvasController } from "./viewController";
import type { CanvasNativeViewServices } from "./viewTypes";

export type { CanvasNativeViewServices } from "./viewTypes";

function readStateRecord(state: unknown): Record<string, unknown> {
  return state && typeof state === "object"
    ? (state as Record<string, unknown>)
    : {};
}

function readPath(state: unknown): string {
  const path = readStateRecord(state).path;
  return typeof path === "string" ? path : "";
}

function readDocEpoch(state: unknown): number {
  const epoch = readStateRecord(state).docEpoch;
  return typeof epoch === "number" ? epoch : 0;
}

function readLine(state: unknown): number | undefined {
  const line = readStateRecord(state).line;
  return typeof line === "number" && Number.isFinite(line) ? line : undefined;
}

function readViewState(state: unknown): unknown {
  return readStateRecord(state).viewState;
}

export function createNativeCanvasView(
  services: CanvasNativeViewServices = {},
): BasaltView {
  let destroyed = false;
  let mountedContainer: HTMLElement | null = null;
  let mountedCtx: ViewMountContext | null = null;
  let controller: CanvasController | null = null;
  let providerDisposable: { dispose(): void } | null = null;
  let currentPath = "";
  let currentEpoch = 0;

  const teardownController = (): void => {
    controller?.dispose();
    controller = null;
  };

  const ensureProvider = (ctx: ViewMountContext): void => {
    if (providerDisposable) return;
    const provider: ViewStateProvider = {
      getViewState: () =>
        controller?.getViewState() ?? {
          type: "canvas",
          x: 0,
          y: 0,
          zoom: 0,
        },
    };
    if (ctx.registerViewStateProvider) {
      providerDisposable = ctx.registerViewStateProvider(provider);
    } else if (ctx.app.viewStates?.register) {
      providerDisposable = ctx.app.viewStates.register(ctx.leaf.id, provider);
    }
  };

  const mountForState = (state: unknown): void => {
    const ctx = mountedCtx;
    const containerEl = mountedContainer;
    if (!ctx || !containerEl || destroyed) return;
    teardownController();
    controller = mountCanvasController({
      containerEl,
      ctx,
      services,
      tab: {
        path: readPath(state),
        line: readLine(state),
        viewState: readViewState(state),
      },
    });
  };

  return {
    type: "canvas",
    mount(containerEl: HTMLElement, ctx: ViewMountContext): void {
      if (destroyed) return;
      mountedContainer = containerEl;
      mountedCtx = ctx;
      const state = ctx.leaf.state;
      currentPath = readPath(state);
      currentEpoch = readDocEpoch(state);
      ensureProvider(ctx);
      mountForState(state);
    },
    updateState(state: unknown, _meta?: ViewStateUpdateMeta): void {
      if (destroyed || !mountedCtx) return;
      const nextPath = readPath(state);
      const nextEpoch = readDocEpoch(state);
      if (nextPath !== currentPath || nextEpoch !== currentEpoch) {
        currentPath = nextPath;
        currentEpoch = nextEpoch;
        mountForState(state);
      }
    },
    onShow(): void {
      controller?.onShow();
    },
    onHide(): void {
      controller?.onHide();
    },
    getViewState(): unknown {
      return (
        controller?.getViewState() ?? { type: "canvas", x: 0, y: 0, zoom: 0 }
      );
    },
    dispose(): void {
      if (destroyed) return;
      destroyed = true;
      teardownController();
      providerDisposable?.dispose();
      providerDisposable = null;
      mountedContainer = null;
      mountedCtx = null;
    },
  };
}
