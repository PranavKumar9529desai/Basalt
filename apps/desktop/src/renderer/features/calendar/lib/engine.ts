/**
 * Pure calendar engine — date/time normalization, event/task mutations,
 * filtering, and FullCalendar projection over the canonical `CalendarModel`.
 *
 * Every mutation returns a new `CalendarModel`; UI components commit through
 * `useEventCalendar`, which persists via `save_calendar`.
 */

import type { EventInput } from "@fullcalendar/core";
import type { CalendarEvent, CalendarModel } from "../types";

const DONE_STATUS = "COMPLETED";
const CONFIRMED_STATUS = "CONFIRMED";

/** Event chip palette mapped to theme tokens. */
export const EVENT_COLORS: readonly { id: string; label: string; token: string }[] = Object.freeze([
  { id: "accent", label: "Accent", token: "var(--sat-accent-primary)" },
  { id: "teal", label: "Teal", token: "var(--sat-state-success)" },
  { id: "rose", label: "Rose", token: "var(--sat-state-danger)" },
  { id: "amber", label: "Amber", token: "var(--sat-state-warning)" },
  { id: "violet", label: "Violet", token: "var(--sat-state-info)" },
]);

export const PRIORITY_OPTIONS: readonly { value: number | undefined; label: string }[] = Object.freeze([
  { value: undefined, label: "None" },
  { value: 1, label: "High" },
  { value: 5, label: "Medium" },
  { value: 9, label: "Low" },
]);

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

export const EMPTY_DRAFT: EventDraft = Object.freeze({
  title: "",
  date: "",
  endDate: "",
  allDay: false,
  description: "",
  color: undefined,
  priority: undefined,
  location: "",
  linked_note: "",
});

const pad2 = (n: number): string => String(n).padStart(2, "0");

function formatLocalDay(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function formatLocalDateTime(d: Date): string {
  return `${formatLocalDay(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

function toLocalInput(iso: string): string {
  return iso.length >= 16 ? iso.slice(0, 16) : iso;
}

function normalizeModelIso(value: string, allDay: boolean): string {
  if (allDay) return value.slice(0, 10);
  if (value.length >= 19) return value.slice(0, 19);
  if (value.length === 16) return `${value}:00`;
  if (value.length === 10) return `${value}T09:00:00`;
  return value;
}

function optionalTrimmed(value: string): string | undefined {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function fieldsFromDraft(draft: EventDraft): Omit<CalendarEvent, "uid" | "status"> {
  return {
    title: draft.title.trim(),
    start: normalizeModelIso(draft.date, draft.allDay),
    end: draft.endDate ? normalizeModelIso(draft.endDate, draft.allDay) : undefined,
    allDay: draft.allDay,
    description: draft.description,
    color: draft.color,
    priority: draft.priority,
    location: optionalTrimmed(draft.location),
    linked_note: optionalTrimmed(draft.linked_note),
  };
}

export function normalizePriorityBucket(
  priority: number | undefined,
): number | undefined {
  if (priority === undefined) return undefined;
  if (priority <= 3) return 1;
  if (priority <= 6) return 5;
  return 9;
}

export function formatDraftDateInput(
  draft: EventDraft,
  which: "date" | "endDate",
): string {
  const raw = draft[which];
  if (!raw) return "";
  return draft.allDay ? raw.slice(0, 10) : toLocalInput(raw);
}

export function setDraftAllDay(
  draft: EventDraft,
  allDay: boolean,
): EventDraft {
  if (draft.allDay === allDay) return draft;
  const convert = (val: string, fallbackTime: string): string => {
    if (!val) return "";
    if (allDay) return val.slice(0, 10);
    return val.length >= 16 ? toLocalInput(val) : `${val.slice(0, 10)}T${fallbackTime}`;
  };
  return {
    ...draft,
    allDay,
    date: convert(draft.date, "09:00"),
    endDate: convert(draft.endDate, "10:00"),
  };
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

export function isDone(event: Pick<CalendarEvent, "status">): boolean {
  return event.status === DONE_STATUS;
}

function colorToken(id: string | undefined): string | undefined {
  return EVENT_COLORS.find((c) => c.id === id)?.token;
}

export function createEventFromDraft(
  model: CalendarModel,
  draft: EventDraft,
): CalendarModel {
  const fields = fieldsFromDraft(draft);
  if (!fields.title) return model;
  return {
    ...model,
    events: [...model.events, { uid: crypto.randomUUID(), ...fields }],
  };
}

export function updateEventFromDraft(
  model: CalendarModel,
  uid: string,
  draft: EventDraft,
): CalendarModel {
  const fields = fieldsFromDraft(draft);
  if (!fields.title) return model;
  return {
    ...model,
    events: model.events.map((e) => (e.uid === uid ? { ...e, ...fields } : e)),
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
