import { Emitter } from "@workspace/ui";
import type { ComposerResolve, ComposerStepRequest } from "@workspace/editor";
import { createComposerGrid, type ComposerGrid } from "./composerGrid";

// Composer overlay state. Owned by the editor feature: the CM6 composer
// extension emits one step at a time, the controller records it here, and the
// app-shell-rendered <ComposerOverlay/> renders it against the anchor and
// resolves it. A plain module store + subscriber set — like the Paste-As
// chooser, this is an interaction, not feature state that warrants a zustand
// store. The single app-wide slot is enforced in packages/editor.

export interface PendingComposerStep {
  request: ComposerStepRequest;
  resolve: ComposerResolve;
  /** Measured anchor rect; `null` while off-screen, and the overlay must not
   *  render until it arrives (a stale position is worse than a blink). */
  rect: DOMRect | null;
  /** Highlighted option index for `grid`/`list` steps. */
  highlight: number;
  /** Highlighted ISO date for `calendar` steps. */
  date: string;
  /** Shared grid controller, owned for the lifetime of a `grid` step. */
  grid: ComposerGrid | null;
}

export interface ComposerOverlayStore {
  show(request: ComposerStepRequest, resolve: ComposerResolve): void;
  getStep(): PendingComposerStep | null;
  close(sessionId: number): void;
  dismiss(): void;
  choose(value: string): void;
  move(delta: number): void;
  hover(index: number): void;
  commit(): void;
  setMonth(month: Date): void;
  subscribe(listener: () => void): () => void;
  reset(): void;
  dispose(): void;
}

/** Owns one composer overlay step slot and its anchor-rect probe. */
export function createComposerOverlayStore(): ComposerOverlayStore {
  let current: PendingComposerStep | null = null;
  let stopRect: (() => void) | null = null;
  let changeEmitter: Emitter<void> | null = null;
  let disposed = false;

  // Constructed on first use, not at module evaluation: the Emitter binding
  // comes from a shared chunk that can still be initializing when this module
  // is imported through a cycle, and `new` on an uninitialized binding throws.
  const emitter = (): Emitter<void> => (changeEmitter ??= new Emitter<void>());
  const publish = (): void => {
    if (!disposed) emitter().fire();
  };
  const clear = (): void => {
    stopRect?.();
    stopRect = null;
    current = null;
  };

  const show = (
    request: ComposerStepRequest,
    resolve: ComposerResolve,
  ): void => {
    if (disposed) return;
    const previous = current;
    const sameStep =
      previous !== null &&
      previous.request.sessionId === request.sessionId &&
      previous.request.step.id === request.step.id;
    const sessionId = request.sessionId;
    if (sameStep) {
      stopRect?.();
      stopRect = null;
      current = { ...previous, request, resolve };
    } else {
      const previousRect =
        previous && previous.request.sessionId === sessionId
          ? previous.rect
          : null;
      clear();
      let grid: ComposerGrid | null = null;
      if (request.step.surface === "grid") {
        grid = createComposerGrid({
          options: request.step.options,
          columns: Math.max(1, request.step.gridColumns ?? 8),
          value: request.step.value,
          onPick: (id) => choose(id),
          onHighlight: (index) => {
            if (
              disposed ||
              !current ||
              current.grid !== grid ||
              current.request.sessionId !== sessionId
            ) {
              return;
            }
            if (current.highlight === index) return;
            current = { ...current, highlight: index };
            publish();
          },
        });
      }
      current = {
        request,
        resolve,
        rect: previousRect,
        highlight: grid?.getHighlight() ?? 0,
        date: request.step.value ?? todayIso(),
        grid,
      };
    }
    stopRect = request.observeRect((rect) => {
      if (disposed || !current || current.request.sessionId !== sessionId) return;
      current = { ...current, rect };
      publish();
    });
    publish();
  };

  const choose = (value: string): void => {
    if (disposed || !current) return;
    const choosing = current;
    try {
      choosing.resolve(value);
    } finally {
      if (current === choosing) {
        clear();
        publish();
      }
    }
  };

  const store: ComposerOverlayStore = {
    show,
    getStep: () => (disposed ? null : current),
    close(sessionId) {
      if (disposed || !current || current.request.sessionId !== sessionId) return;
      clear();
      publish();
    },
    dismiss() {
      if (disposed || !current) return;
      const { resolve } = current;
      clear();
      publish();
      resolve(null);
    },
    choose,
    move(delta) {
      if (disposed || !current) return;
      if (current.request.step.surface === "grid") {
        current.grid?.move(delta);
        return;
      }
      if (current.request.step.surface === "calendar") {
        current = { ...current, date: shiftIsoDate(current.date, delta) };
        publish();
        return;
      }
      const count = current.request.step.options.length;
      if (count === 0) return;
      current = {
        ...current,
        highlight: (current.highlight + delta + count) % count,
      };
      publish();
    },
    hover(index) {
      if (disposed || !current || current.request.step.surface !== "grid") return;
      if (index < 0 || index >= current.request.step.options.length) return;
      current.grid?.setHighlight(index);
    },
    commit() {
      if (disposed || !current) return;
      if (current.request.step.surface === "grid") {
        current.grid?.commit();
        return;
      }
      if (current.request.step.surface === "calendar") {
        choose(current.date);
        return;
      }
      const option = current.request.step.options[current.highlight];
      if (option) choose(option.id);
    },
    setMonth(month) {
      if (disposed || !current || current.request.step.surface !== "calendar") return;
      const day = Number(current.date.slice(8, 10));
      const lastDay = new Date(
        month.getFullYear(),
        month.getMonth() + 1,
        0,
      ).getDate();
      current = {
        ...current,
        date: formatIsoDate(
          new Date(
            month.getFullYear(),
            month.getMonth(),
            Math.min(day, lastDay),
          ),
        ),
      };
      publish();
    },
    subscribe(listener) {
      if (disposed) return () => {};
      const sub = emitter().event(listener);
      return () => sub.dispose();
    },
    reset() {
      const pending = current;
      clear();
      publish();
      pending?.resolve(null);
    },
    dispose() {
      if (disposed) return;
      const pending = current;
      disposed = true;
      clear();
      changeEmitter?.dispose();
      changeEmitter = null;
      pending?.resolve(null);
    },
  };
  return store;
}

let activeComposerStore: ComposerOverlayStore | null = null;

/** Install the active vault runtime's composer overlay store; null clears it. */
export function installComposerOverlayStore(
  store: ComposerOverlayStore | null,
): void {
  activeComposerStore = store;
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

/** Local calendar date → `YYYY-MM-DD` (never UTC: a task due "today" must not
 *  become yesterday west of Greenwich). */
export function formatIsoDate(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** `YYYY-MM-DD` → local midnight. */
export function parseIsoDate(iso: string): Date {
  return new Date(
    Number(iso.slice(0, 4)),
    Number(iso.slice(5, 7)) - 1,
    Number(iso.slice(8, 10)),
  );
}

export function shiftIsoDate(iso: string, days: number): string {
  const date = parseIsoDate(iso);
  date.setDate(date.getDate() + days);
  return formatIsoDate(date);
}

function todayIso(): string {
  return formatIsoDate(new Date());
}

/** Record the step the editor wants rendered, replacing any previous one. */
export function showComposerStep(
  request: ComposerStepRequest,
  resolve: ComposerResolve,
): void {
  activeComposerStore?.show(request, resolve);
}

export function getComposerStep(): PendingComposerStep | null {
  return activeComposerStore?.getStep() ?? null;
}

/** The editor ended the session; drop it only if it is still the same one. */
export function closeComposerStep(sessionId: number): void {
  activeComposerStore?.close(sessionId);
}

/** Cancel the step. Eager flows keep the picks already written; staged flows
 *  discard the draft. */
export function dismissComposerStep(): void {
  activeComposerStore?.dismiss();
}

/** Accept an option id (or an ISO date for the calendar step). */
export function chooseComposerStep(value: string): void {
  activeComposerStore?.choose(value);
}

/** Move the grid highlight, or the calendar day (±1 day / ±7 days). Grid
 *  steps move without wrapping: out-of-bounds targets clamp to the edge. */
export function moveComposerStep(delta: number): void {
  activeComposerStore?.move(delta);
}

/** Hover a grid cell: move the highlight without committing. */
export function hoverComposerStep(index: number): void {
  activeComposerStore?.hover(index);
}

/** Commit whatever is highlighted — the Enter key and the modeless default. */
export function commitComposerStep(): void {
  activeComposerStore?.commit();
}

/** Follow the calendar's month navigation with the highlight, so Enter never
 *  commits a day the user cannot see. */
export function setComposerMonth(month: Date): void {
  activeComposerStore?.setMonth(month);
}

/**
 * Apply one overlay keyboard key (arrow movement, Enter/Tab commit) to the
 * active step. The host registers this in the overlay's isolated key scope so
 * keystrokes stay in the composer while the editor keeps focus.
 */
export function handleComposerStepKey(event: KeyboardEvent): boolean {
  const pending = getComposerStep();
  if (!pending) return false;
  const surface = pending.request.step.surface;
  if (surface === "grid") {
    if (event.key === "Tab") {
      pending.grid?.commit();
      return Boolean(pending.grid);
    }
    return pending.grid?.handleKey(event) ?? false;
  }
  switch (event.key) {
    case "ArrowLeft":
      moveComposerStep(-1);
      return true;
    case "ArrowRight":
      moveComposerStep(1);
      return true;
    case "ArrowUp":
      moveComposerStep(surface === "calendar" ? -7 : -1);
      return true;
    case "ArrowDown":
      moveComposerStep(surface === "calendar" ? 7 : 1);
      return true;
    case "Enter":
    case "Tab":
      commitComposerStep();
      return true;
    default:
      return false;
  }
}

export function subscribeComposerStep(listener: () => void): () => void {
  return activeComposerStore?.subscribe(listener) ?? (() => {});
}
