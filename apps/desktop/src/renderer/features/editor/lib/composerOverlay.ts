import { Emitter } from "@workspace/ui";
import type { ComposerResolve, ComposerStepRequest } from "@workspace/editor";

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
}

let current: PendingComposerStep | null = null;
let stopRect: (() => void) | null = null;
let changeEmitter: Emitter<void> | null = null;

// Constructed on first use, not at module evaluation: the Emitter binding comes
// from a shared chunk that can still be initializing when this module is
// imported through a cycle, and `new` on an uninitialized binding throws.
function emitter(): Emitter<void> {
  return (changeEmitter ??= new Emitter<void>());
}

function publish(): void {
  emitter().fire();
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

function clear(): void {
  stopRect?.();
  stopRect = null;
  current = null;
}

/** Record the step the editor wants rendered, replacing any previous one. */
export function showComposerStep(
  request: ComposerStepRequest,
  resolve: ComposerResolve,
): void {
  const previous = current;
  const sameStep =
    previous !== null &&
    previous.request.sessionId === request.sessionId &&
    previous.request.step.id === request.step.id;
  const sessionId = request.sessionId;
  if (sameStep) {
    // Update in place: clearing the slot would unmount the overlay for a frame
    // and look like the palette closed and reopened.
    stopRect?.();
    stopRect = null;
    current = { ...previous, request, resolve };
  } else {
    clear();
    const defaultHighlight =
      request.step.surface === "grid" && request.step.value
        ? Math.max(
            0,
            request.step.options.findIndex((option) => option.id === request.step.value),
          )
        : 0;
    current = {
      request,
      resolve,
      rect: null,
      highlight: defaultHighlight,
      date: request.step.value ?? todayIso(),
    };
  }
  stopRect = request.observeRect((rect) => {
    if (!current || current.request.sessionId !== sessionId) return;
    current = { ...current, rect };
    publish();
  });
  publish();
}

export function getComposerStep(): PendingComposerStep | null {
  return current;
}

/** The editor ended the session; drop it only if it is still the same one. */
export function closeComposerStep(sessionId: number): void {
  if (!current || current.request.sessionId !== sessionId) return;
  clear();
  publish();
}

/** Cancel the step. Eager flows keep the picks already written; staged flows
 *  discard the draft. */
export function dismissComposerStep(): void {
  if (!current) return;
  const { resolve } = current;
  clear();
  publish();
  resolve(null);
}

/** Accept an option id (or an ISO date for the calendar step). */
export function chooseComposerStep(value: string): void {
  if (!current) return;
  const { resolve } = current;
  // Clear before resolving: the resolve dispatches synchronously and may
  // publish the next step through the same store.
  clear();
  publish();
  resolve(value);
}

/** Move the grid highlight, or the calendar day (±1 day / ±7 days). Grid
 *  steps move without wrapping: out-of-bounds targets clamp to the edge. */
export function moveComposerStep(delta: number): void {
  if (!current) return;
  if (current.request.step.surface === "calendar") {
    current = { ...current, date: shiftIsoDate(current.date, delta) };
    publish();
    return;
  }
  const count = current.request.step.options.length;
  if (count === 0) return;
  if (current.request.step.surface === "grid") {
    const columns = Math.max(1, current.request.step.gridColumns ?? 8);
    const index = Math.min(count - 1, Math.max(0, current.highlight + delta));
    const column = index % columns;
    const currentColumn = current.highlight % columns;
    // A vertical move that would leave the row range keeps the column.
    const next =
      Math.abs(delta) === columns && column !== currentColumn
        ? current.highlight
        : index;
    current = { ...current, highlight: next };
    publish();
    return;
  }
  current = {
    ...current,
    highlight: (current.highlight + delta + count) % count,
  };
  publish();
}

/** Hover a grid cell: move the highlight without committing. */
export function hoverComposerStep(index: number): void {
  if (!current || current.request.step.surface !== "grid") return;
  if (index < 0 || index >= current.request.step.options.length) return;
  current = { ...current, highlight: index };
  publish();
}

/** Commit whatever is highlighted — the Enter key and the modeless default. */
export function commitComposerStep(): void {
  if (!current) return;
  if (current.request.step.surface === "calendar") {
    chooseComposerStep(current.date);
    return;
  }
  const option = current.request.step.options[current.highlight];
  if (option) chooseComposerStep(option.id);
}

/** Follow the calendar's month navigation with the highlight, so Enter never
 *  commits a day the user cannot see. */
export function setComposerMonth(month: Date): void {
  if (!current || current.request.step.surface !== "calendar") return;
  const day = Number(current.date.slice(8, 10));
  const lastDay = new Date(
    month.getFullYear(),
    month.getMonth() + 1,
    0,
  ).getDate();
  current = {
    ...current,
    date: formatIsoDate(
      new Date(month.getFullYear(), month.getMonth(), Math.min(day, lastDay)),
    ),
  };
  publish();
}

export function subscribeComposerStep(listener: () => void): () => void {
  const sub = emitter().event(listener);
  return () => sub.dispose();
}
