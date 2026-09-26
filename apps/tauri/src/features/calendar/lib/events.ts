/**
 * Pure event mutations — create/move/edit/delete over the calendar model.
 *
 * Every function returns a NEW model; components commit through the autosave
 * hook, which serializes via `save_calendar`. Nothing here touches IPC or
 * the DOM. UID via `crypto.randomUUID()` — no guest clock needed.
 */

import type { CalendarEvent, CalendarModel } from "../types";

export function createEvent(input: {
  title: string;
  start: string;
  end?: string;
  allDay?: boolean;
  description?: string;
}): CalendarEvent {
  return {
    uid: crypto.randomUUID(),
    title: input.title,
    start: input.start,
    end: input.end,
    allDay: input.allDay ?? false,
    description: input.description ?? "",
  };
}

export function addEvent(model: CalendarModel, event: CalendarEvent): CalendarModel {
  return { ...model, events: [...model.events, event] };
}

export function moveEvent(
  model: CalendarModel,
  uid: string,
  patch: Partial<Pick<CalendarEvent, "start" | "end">>,
): CalendarModel {
  return {
    ...model,
    events: model.events.map((e) => (e.uid === uid ? { ...e, ...patch } : e)),
  };
}

export function editEvent(
  model: CalendarModel,
  uid: string,
  patch: Partial<Pick<CalendarEvent, "title" | "start" | "end" | "allDay" | "description">>,
): CalendarModel {
  return {
    ...model,
    events: model.events.map((e) => (e.uid === uid ? { ...e, ...patch } : e)),
  };
}
export function deleteEvent(model: CalendarModel, uid: string): CalendarModel {
  return { ...model, events: model.events.filter((e) => e.uid !== uid) };
}

/** ICS `STATUS` value the leaf treats as done. */
export const DONE_STATUS = "COMPLETED";

export function isDone(event: Pick<CalendarEvent, "status">): boolean {
  return event.status === DONE_STATUS;
}

export function setDone(
  model: CalendarModel,
  uid: string,
  done: boolean,
): CalendarModel {
  return {
    ...model,
    events: model.events.map((e) =>
      e.uid === uid ? { ...e, status: done ? DONE_STATUS : "CONFIRMED" } : e,
    ),
  };
}

export function toggleDone(model: CalendarModel, uid: string): CalendarModel {
  const target = model.events.find((e) => e.uid === uid);
  if (!target) return model;
  return setDone(model, uid, !isDone(target));
}

export function setColor(
  model: CalendarModel,
  uid: string,
  color: string | undefined,
): CalendarModel {
  return {
    ...model,
    events: model.events.map((e) => (e.uid === uid ? { ...e, color } : e)),
  };
}

/** Events the leaf should render: title search + hide-completed. */
export function visibleEvents(
  model: CalendarModel,
  query: string,
  hideDone: boolean,
): CalendarEvent[] {
  const q = query.trim().toLowerCase();
  return model.events.filter((e) => {
    if (hideDone && isDone(e)) return false;
    if (q === "") return true;
    return (
      e.title.toLowerCase().includes(q) ||
      (e.description ?? "").toLowerCase().includes(q)
    );
  });
}
