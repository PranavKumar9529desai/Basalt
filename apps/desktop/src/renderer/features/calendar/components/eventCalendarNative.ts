/**
 * Native `BasaltView` calendar leaf wired directly to
 * `ctx.app.documentAuthority` and `ctx.app.endpoints` (ADR-0140, ADR-0151).
 * Zero React or `@fullcalendar/react` imports.
 */

import type {
  BasaltView,
  DocumentLease,
  LeafAdapter,
  ViewMountContext,
} from "@workspace/app-api";
import { expectSuccess } from "@workspace/platform";
import type { CalendarModel } from "../types";
import {
  mountEventCalendar,
  normalizeViewId,
  type CalendarLeafViewState,
  type EventCalendarHandle,
} from "./eventCalendarMount";

export {
  mountEventCalendar,
  normalizeViewId,
  type CalendarDocumentPort,
  type CalendarDocumentSnapshot,
  type CalendarLeafViewState,
  type EventCalendarHandle,
  type MountEventCalendarOptions,
} from "./eventCalendarMount";

const SAVE_DEBOUNCE_MS = 450;

export interface CreateEventCalendarViewOptions {
  readonly openNote?: (path: string) => Promise<string | null>;
  readonly dialogContainer?: HTMLElement;
}

function readLeafPath(state: unknown): string {
  if (state && typeof state === "object") {
    const path = (state as { path?: unknown }).path;
    if (typeof path === "string") return path;
  }
  return "";
}

function readDocEpoch(state: unknown): number {
  if (state && typeof state === "object") {
    const epoch = (state as { docEpoch?: unknown }).docEpoch;
    if (typeof epoch === "number") return epoch;
  }
  return 0;
}

function fingerprintCalendar(model: CalendarModel): string {
  return JSON.stringify(model);
}

/**
 * Create a native `BasaltView` calendar leaf wired directly to
 * `ctx.app.documentAuthority` and `ctx.app.endpoints` (ADR-0140, ADR-0151).
 */
export function createEventCalendarView(
  options: CreateEventCalendarViewOptions = {},
): BasaltView {
  let handle: EventCalendarHandle | null = null;
  let currentCtx: ViewMountContext | null = null;
  let currentPath = "";
  let currentEpoch = 0;
  let lease: DocumentLease | null = null;
  let currentModel: CalendarModel | null = null;
  let hasConflict = false;
  let isLoaded = false;
  let loadSeq = 0;
  let disposed = false;

  const pushSnapshot = () => {
    handle?.updateDocument({
      model: currentModel,
      isLoaded,
      hasConflict,
    });
  };

  const releaseLease = () => {
    const prev = lease;
    lease = null;
    if (prev) void prev.release();
  };

  const loadPath = (path: string) => {
    const ctx = currentCtx;
    if (!ctx || disposed) return;
    const seq = ++loadSeq;
    releaseLease();
    currentModel = null;
    hasConflict = false;
    isLoaded = false;
    pushSnapshot();

    if (!path) {
      isLoaded = true;
      pushSnapshot();
      return;
    }

    const adapter: LeafAdapter<CalendarModel> = {
      serialize: () => currentModel as CalendarModel,
      load: () =>
        ctx.app.endpoints.binaryBody
          .read_calendar_with_rev({ path })
          .then(expectSuccess)
          .then((bundle) => ({
            doc: JSON.parse(
              new TextDecoder("utf-8", { fatal: true }).decode(bundle.body),
            ) as CalendarModel,
            rev: bundle.metadata.rev,
          })),
      persist: (model, cas) =>
        ctx.app.endpoints.bytes
          .save_calendar(
            {
              path,
              expected_rev: cas.expected,
              force: cas.force,
            },
            new TextEncoder().encode(JSON.stringify(model)),
          )
          .then(expectSuccess),
      fingerprint: fingerprintCalendar,
      apply: (nextModel) => {
        if (disposed || seq !== loadSeq) return false;
        currentModel = nextModel;
        hasConflict = false;
        isLoaded = true;
        pushSnapshot();
        return true;
      },
      onConflict: (state) => {
        if (disposed || seq !== loadSeq) return;
        hasConflict = state !== null;
        pushSnapshot();
      },
    };

    void adapter.load().then(
      (loaded) => {
        if (disposed || seq !== loadSeq) return;
        currentModel = loaded.doc;
        isLoaded = true;
        lease = ctx.app.documentAuthority.acquire<CalendarModel>(
          path,
          ctx.leaf.id,
          adapter,
          loaded,
          { debounceMs: SAVE_DEBOUNCE_MS },
        );
        pushSnapshot();
      },
      () => {
        if (disposed || seq !== loadSeq) return;
        currentModel = null;
        isLoaded = true;
        pushSnapshot();
      },
    );
  };

  const applyMutation = (updater: (model: CalendarModel) => CalendarModel) => {
    if (disposed || !currentModel) return;
    const next = updater(currentModel);
    if (next === currentModel) return;
    currentModel = next;
    pushSnapshot();
    lease?.mutated();
  };

  return {
    type: "calendar",
    mount(containerEl: HTMLElement, ctx: ViewMountContext): void {
      if (disposed) return;
      currentCtx = ctx;
      currentPath = readLeafPath(ctx.leaf.state);
      currentEpoch = readDocEpoch(ctx.leaf.state);
      const savedState = ctx.leaf.state as Partial<CalendarLeafViewState> | undefined;

      handle = mountEventCalendar(containerEl, {
        initial: { model: null, isLoaded: false, hasConflict: false },
        initialView: normalizeViewId(savedState?.view),
        initialDate:
          typeof savedState?.activeDate === "string"
            ? savedState.activeDate
            : undefined,
        dialogContainer: options.dialogContainer,
        port: {
          applyMutation,
          resolveConflictKeepMine: () => {
            if (lease) void lease.resolveKeepMine();
          },
          resolveConflictReload: () => {
            if (lease) void lease.resolveReload();
          },
          openNote: options.openNote,
        },
      });

      loadPath(currentPath);
    },
    updateState(state: unknown): void {
      if (disposed) return;
      const nextPath = readLeafPath(state);
      const nextEpoch = readDocEpoch(state);
      if (nextPath !== currentPath || nextEpoch !== currentEpoch) {
        currentPath = nextPath;
        currentEpoch = nextEpoch;
        handle?.resetTransientState();
        loadPath(nextPath);
      }
    },
    onShow(): void {
      handle?.onShow();
    },
    onHide(): void {
      handle?.onHide();
    },
    getViewState(): unknown {
      return handle?.getViewState();
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      loadSeq += 1;
      releaseLease();
      handle?.destroy();
      handle = null;
      currentCtx = null;
    },
  };
}
