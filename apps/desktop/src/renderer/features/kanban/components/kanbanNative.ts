/**
 * Native `BasaltView` kanban leaf wired to `ctx.app.documentAuthority`,
 * `ctx.app.endpoints` and `ctx.app.events` external vault batches. Zero React
 * imports; the temporary React wrapper shares `mountKanbanView`.
 */
import type {
  BasaltView,
  DocumentAuthority,
  FileChangeBatch,
  ViewMountContext,
  ViewStateUpdateMeta,
} from "@workspace/app-api";
import { createBoardPrefs } from "../lib/boardPrefs";
import {
  KanbanDocumentController,
  vaultExternalChangeToFileBatch,
  type KanbanEndpointQueries,
} from "../hooks/kanbanDocumentLease";
import {
  mountKanbanView,
  type KanbanLeafViewState,
  type KanbanViewMountHandle,
} from "./native/view";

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

function readViewState(state: unknown): unknown {
  return readStateRecord(state).viewState;
}

/**
 * Create a native `BasaltView` kanban leaf wired directly to the hub's
 * document authority, endpoint tables and vault external-change events.
 */
export function createKanbanView(): BasaltView {
  let destroyed = false;
  let mountedContainer: HTMLElement | null = null;
  let mountedCtx: ViewMountContext | null = null;
  let controller: KanbanDocumentController | null = null;
  let handle: KanbanViewMountHandle | null = null;
  let providerDisposable: { dispose(): void } | null = null;
  let currentPath = "";
  let currentEpoch = 0;

  const teardownContent = () => {
    handle?.destroy();
    handle = null;
    controller?.destroy();
    controller = null;
  };

  const mountForPath = (path: string, viewState: unknown) => {
    const ctx = mountedCtx;
    const container = mountedContainer;
    if (!ctx || !container || destroyed) return;
    teardownContent();

    const queries = ctx.app.endpoints.queries as unknown as KanbanEndpointQueries;
    const authority = ctx.app.documentAuthority as DocumentAuthority;
    const subscribeExternal = (
      handler: (batch: FileChangeBatch) => void,
    ): (() => void) => {
      const off = ctx.app.events.on("vault:external-changed", (batch) => {
        handler(vaultExternalChangeToFileBatch(batch));
      });
      return typeof off === "function" ? off : () => {};
    };

    const nextController = new KanbanDocumentController({
      path,
      leafId: ctx.leaf.id,
      queries,
      authority,
      subscribeExternal,
    });
    controller = nextController;
    const prefs = createBoardPrefs();
    handle = mountKanbanView(container, {
      controller: nextController,
      prefs,
      initialViewState: viewState,
    });
    void nextController.load();
  };

  const ensureProvider = (ctx: ViewMountContext) => {
    if (providerDisposable) return;
    const getViewState = (): KanbanLeafViewState =>
      handle?.getViewState() ?? { type: "kanban", boardScrollLeft: 0 };
    if (ctx.registerViewStateProvider) {
      providerDisposable = ctx.registerViewStateProvider({ getViewState });
    } else if (ctx.app.viewStates?.register) {
      providerDisposable = ctx.app.viewStates.register(ctx.leaf.id, {
        getViewState,
      });
    }
  };

  return {
    type: "kanban",
    mount(containerEl: HTMLElement, ctx: ViewMountContext): void {
      if (destroyed) return;
      mountedContainer = containerEl;
      mountedCtx = ctx;
      const state = ctx.leaf.state;
      currentPath = readPath(state);
      currentEpoch = readDocEpoch(state);
      ensureProvider(ctx);
      mountForPath(currentPath, readViewState(state));
    },
    updateState(state: unknown, _meta?: ViewStateUpdateMeta): void {
      if (destroyed || !mountedCtx) return;
      const nextPath = readPath(state);
      const nextEpoch = readDocEpoch(state);
      const viewState = readViewState(state);
      if (nextPath !== currentPath || nextEpoch !== currentEpoch) {
        currentPath = nextPath;
        currentEpoch = nextEpoch;
        mountForPath(nextPath, viewState);
      } else {
        handle?.updateViewState(viewState);
      }
    },
    onShow(): void {
      handle?.onShow();
    },
    onHide(): void {
      handle?.onHide();
    },
    getViewState(): KanbanLeafViewState {
      return handle?.getViewState() ?? { type: "kanban", boardScrollLeft: 0 };
    },
    dispose(): void {
      if (destroyed) return;
      destroyed = true;
      teardownContent();
      providerDisposable?.dispose();
      providerDisposable = null;
      mountedContainer = null;
      mountedCtx = null;
    },
  };
}
