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
