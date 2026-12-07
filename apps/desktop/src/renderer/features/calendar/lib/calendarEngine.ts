/**
 * Pure calendar engine — date/time normalization, event/task mutations,
 * filtering, and FullCalendar projection over the canonical `CalendarModel`.
 *
 * Every mutation returns a new `CalendarModel`; UI components commit through
 * `useEventCalendar`, which persists via `save_calendar`.
 */

import type { EventInput } from "@fullcalendar/core";
import type { CalendarEvent, CalendarModel } from "../types";

export const DONE_STATUS = "COMPLETED";
export const CONFIRMED_STATUS = "CONFIRMED";

/** Event chip palette mapped to theme tokens. */
export const EVENT_COLORS: { id: string; label: string; token: string }[] = [
  { id: "accent", label: "Accent", token: "var(--sat-accent-primary)" },
  { id: "teal", label: "Teal", token: "var(--sat-state-success)" },
  { id: "rose", label: "Rose", token: "var(--sat-state-danger)" },
  { id: "amber", label: "Amber", token: "var(--sat-state-warning)" },
  { id: "violet", label: "Violet", token: "var(--sat-state-info)" },
];

export const PRIORITY_OPTIONS: { value: number | undefined; label: string }[] = [
  { value: undefined, label: "None" },
  { value: 1, label: "High" },
  { value: 5, label: "Medium" },
  { value: 9, label: "Low" },
];

export interface EventDraft {
  title: string;
  date: string;
  endDate: string;
  allDay: boolean;
  description: string;
  color: string | undefined;
  priority: number | undefined;
  location: string;
  linked_note: string;
}

export const EMPTY_DRAFT: EventDraft = {
  title: "",
  date: "",
  endDate: "",
  allDay: false,
  description: "",
  color: undefined,
  priority: undefined,
  location: "",
  linked_note: "",
};

const pad2 = (n: number): string => String(n).padStart(2, "0");

export function formatLocalDay(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function formatLocalDateTime(d: Date): string {
  return `${formatLocalDay(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

/** `2026-09-26T10:00:00` -> `2026-09-26T10:00` for `<input type="datetime-local">`. */
export function toLocalInput(iso: string): string {
  return iso.length >= 16 ? iso.slice(0, 16) : iso;
}

/** Normalize form/input timestamps into the canonical model ISO shape (`YYYY-MM-DD` or `YYYY-MM-DDTHH:MM:SS`). */
export function normalizeModelIso(value: string, allDay: boolean): string {
  if (allDay) return value.slice(0, 10);
  if (value.length >= 19) return value.slice(0, 19);
  if (value.length === 16) return `${value}:00`;
  if (value.length === 10) return `${value}T09:00:00`;
  return value;
}

export function draftForCreate(
  dateIso: string,
  allDay: boolean,
  endDateIso?: string,
): EventDraft {
  const date = allDay
    ? dateIso.slice(0, 10)
    : dateIso.length >= 16
      ? toLocalInput(dateIso)
      : `${dateIso.slice(0, 10)}T09:00`;
  const endDate = endDateIso
    ? allDay
      ? endDateIso.slice(0, 10)
      : toLocalInput(endDateIso)
    : "";
  return {
    ...EMPTY_DRAFT,
    date,
    endDate,
    allDay,
  };
}

export function draftFromEvent(event: CalendarEvent): EventDraft {
  return {
    title: event.title,
    date: event.allDay ? event.start.slice(0, 10) : toLocalInput(event.start),
    endDate: event.end
      ? event.allDay
        ? event.end.slice(0, 10)
        : toLocalInput(event.end)
      : "",
    allDay: event.allDay,
    description: event.description ?? "",
    color: event.color,
    priority: event.priority,
    location: event.location ?? "",
    linked_note: event.linked_note ?? "",
  };
}

function optionalTrimmed(value: string): string | undefined {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function isDone(event: Pick<CalendarEvent, "status">): boolean {
  return event.status === DONE_STATUS;
}

export function colorToken(id: string | undefined): string | undefined {
  return EVENT_COLORS.find((c) => c.id === id)?.token;
}

export function priorityLabel(priority: number | undefined): string | undefined {
  if (priority === undefined) return undefined;
  if (priority <= 3) return "High";
  if (priority <= 6) return "Medium";
  return "Low";
}

export function createEventFromDraft(
  model: CalendarModel,
  draft: EventDraft,
): CalendarModel {
  const title = draft.title.trim();
  if (!title) return model;
  const start = normalizeModelIso(draft.date, draft.allDay);
  const end = draft.endDate
    ? normalizeModelIso(draft.endDate, draft.allDay)
    : undefined;
  const event: CalendarEvent = {
    uid: crypto.randomUUID(),
    title,
    start,
    end,
    allDay: draft.allDay,
    description: draft.description,
    color: draft.color,
    priority: draft.priority,
    location: optionalTrimmed(draft.location),
    linked_note: optionalTrimmed(draft.linked_note),
  };
  return { ...model, events: [...model.events, event] };
}

export function updateEventFromDraft(
  model: CalendarModel,
  uid: string,
  draft: EventDraft,
): CalendarModel {
  const title = draft.title.trim();
  if (!title) return model;
  const start = normalizeModelIso(draft.date, draft.allDay);
  const end = draft.endDate
    ? normalizeModelIso(draft.endDate, draft.allDay)
    : undefined;
  return {
    ...model,
    events: model.events.map((e) =>
      e.uid === uid
        ? {
            ...e,
            title,
            start,
            end,
            allDay: draft.allDay,
            description: draft.description,
            color: draft.color,
            priority: draft.priority,
            location: optionalTrimmed(draft.location),
            linked_note: optionalTrimmed(draft.linked_note),
          }
        : e,
    ),
  };
}

export function moveOrResizeEvent(
  model: CalendarModel,
  uid: string,
  start: Date,
  end: Date | null,
  allDay: boolean,
): CalendarModel {
  const fmt = (d: Date) => (allDay ? formatLocalDay(d) : formatLocalDateTime(d));
  return {
    ...model,
    events: model.events.map((e) =>
      e.uid === uid
        ? {
            ...e,
            allDay,
            start: fmt(start),
            end: end ? fmt(end) : undefined,
          }
        : e,
    ),
  };
}

export function toggleEventDone(
  model: CalendarModel,
  uid: string,
): CalendarModel {
  return {
    ...model,
    events: model.events.map((e) =>
      e.uid === uid
        ? { ...e, status: isDone(e) ? CONFIRMED_STATUS : DONE_STATUS }
        : e,
    ),
  };
}

export function deleteEvent(model: CalendarModel, uid: string): CalendarModel {
  return { ...model, events: model.events.filter((e) => e.uid !== uid) };
}

/** Events rendered in the leaf: query match across title/description/location/note + hide-completed. */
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
      (e.description ?? "").toLowerCase().includes(q) ||
      (e.location ?? "").toLowerCase().includes(q) ||
      (e.linked_note ?? "").toLowerCase().includes(q)
    );
  });
}

export function toFullCalendarEvents(
  model: CalendarModel,
  query: string,
  hideDone: boolean,
): EventInput[] {
  return visibleEvents(model, query, hideDone).map((e) => {
    const classNames: string[] = [];
    if (isDone(e)) classNames.push("event-calendar-done");
    if (e.priority !== undefined && e.priority <= 3) {
      classNames.push("event-calendar-priority-high");
    }
    const token = colorToken(e.color);
    return {
      id: e.uid,
      title: e.title,
      start: e.start,
      end: e.end,
      allDay: e.allDay,
      classNames,
      backgroundColor: token,
      borderColor: token,
      extendedProps: {
        description: e.description ?? "",
        done: isDone(e),
        priority: e.priority,
        location: e.location,
        linkedNote: e.linked_note,
      },
    };
  });
}
