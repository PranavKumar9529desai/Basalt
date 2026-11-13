/**
 * Widget ledger — every `BlockWidget` lifecycle event, attributed.
 *
 * `rebuildStats.toDom` answers "how many"; this answers "which spec, which
 * content key, which frame". Bounded ring: the newest events win, so a long
 * session cannot grow without limit while attached.
 */
import { frameNow, noteWidgetEvent } from "./frame";
import type { WidgetEvent, WidgetEventKind } from "./types";

const MAX_EVENTS = 512;

let enabled = false;
const events: WidgetEvent[] = [];

/** One boolean check on the widget hot path; recording is off unless a session
 *  attached. */
export function ledgerEnabled(): boolean {
  return enabled;
}

export function setLedgerEnabled(on: boolean): void {
  enabled = on;
  if (!on) events.length = 0;
}

export function recordWidget(
  kind: WidgetEventKind,
  specId: string,
  key: string,
  mode: string,
  from: number,
  ms = 0,
): void {
  if (!enabled) return;
  events.push({
    kind,
    specId,
    key,
    mode,
    from,
    ms,
    t: performance.now(),
    frame: frameNow(),
  });
  if (events.length > MAX_EVENTS) events.shift();
  noteWidgetEvent();
}

export function widgetEvents(): readonly WidgetEvent[] {
  return events;
}

export function clearWidgetEvents(): void {
  events.length = 0;
}
