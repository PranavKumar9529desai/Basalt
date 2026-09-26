import { useEffect, useState } from "react";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import interactionPlugin, {
  type DateClickArg,
  type EventResizeDoneArg,
} from "@fullcalendar/interaction";
import type { EventClickArg, EventDropArg } from "@fullcalendar/core";
import listPlugin from "@fullcalendar/list";
import timeGridPlugin from "@fullcalendar/timegrid";
import { emit, getSnapshot, subscribe, type Snapshot, type SnapshotEvent } from "./bridge";

type CalendarView = "dayGridMonth" | "timeGridWeek" | "timeGridDay" | "listWeek";

interface EventForm {
  title: string;
  date: string;
  allDay: boolean;
  description: string;
}

const PLUGIN_ID = "basalt.calendar";
const MUTATE_EVENT = `${PLUGIN_ID}:ui:mutate`;
const REQUEST_EVENT = `${PLUGIN_ID}:ui:request`;

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function toLocalInput(start: string): string {
  return start.length >= 16 ? start.slice(0, 16) : start;
}

function fromLocalInput(value: string, allDay: boolean): string {
  if (allDay) return value.slice(0, 10);
  return value.length === 16 ? `${value}:00` : value;
}

export function App() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(() => getSnapshot());
  const [view, setView] = useState<CalendarView>("dayGridMonth");
  const [calendarApi, setCalendarApi] = useState<{ changeView: (v: string) => void } | null>(null);
  const [dialog, setDialog] = useState<
    | { mode: "create"; date: string }
    | { mode: "edit"; event: SnapshotEvent }
    | null
  >(null);
  const [form, setForm] = useState<EventForm>({ title: "", date: "", allDay: false, description: "" });

  useEffect(() => subscribe(setSnapshot), []);

  // Ask the guest for a fresh snapshot — covers the race where the guest
  // emitted before this frame mounted.
  useEffect(() => {
    emit(REQUEST_EVENT, "");
  }, []);

  const mutate = (payload: unknown) => emit(MUTATE_EVENT, payload);

  const fcEvents = (snapshot?.events ?? []).map((e) => ({
    id: e.uid,
    title: e.title,
    start: e.start,
    end: e.end,
    allDay: e.allDay,
    extendedProps: { description: e.description ?? "" },
  }));

  const openCreate = (date: string, timed: boolean) => {
    setForm({
      title: "",
      date: timed ? date.slice(0, 16) : `${date.slice(0, 10)}T09:00`,
      allDay: !timed,
      description: "",
    });
    setDialog({ mode: "create", date });
  };

  const openEdit = (event: SnapshotEvent) => {
    setForm({
      title: event.title,
      date: toLocalInput(event.start),
      allDay: event.allDay,
      description: event.description ?? "",
    });
    setDialog({ mode: "edit", event });
  };

  const submitDialog = () => {
    if (!snapshot || !dialog || form.title.trim().length === 0) return;
    const start = fromLocalInput(form.date, form.allDay);
    if (dialog.mode === "create") {
      mutate({
        op: "create",
        path: snapshot.path,
        title: form.title.trim(),
        start,
        allDay: form.allDay,
        description: form.description,
      });
    } else {
      mutate({
        op: "edit",
        path: snapshot.path,
        uid: dialog.event.uid,
        title: form.title.trim(),
        start,
        allDay: form.allDay,
        description: form.description,
      });
    }
    setDialog(null);
  };

  const deleteEvent = () => {
    if (!snapshot || !dialog || dialog.mode !== "edit") return;
    mutate({ op: "delete", path: snapshot.path, uid: dialog.event.uid });
    setDialog(null);
  };

  const onDateClick = (arg: DateClickArg) => {
    openCreate(arg.dateStr.length >= 16 ? arg.dateStr.slice(0, 16) : arg.dateStr, !arg.allDay);
  };

  const onEventClick = (arg: EventClickArg) => {
    const found = (snapshot?.events ?? []).find((e) => e.uid === arg.event.id);
    if (found) openEdit(found);
  };

  const moveTo = (id: string, start: Date | null, allDay: boolean, revert: () => void) => {
    if (!start) return revert();
    const next = allDay
      ? `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`
      : `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}T${pad(start.getHours())}:${pad(start.getMinutes())}:00`;
    mutate({ op: "move", path: snapshot?.path, uid: id, start: next });
  };

  const onEventDrop = (arg: EventDropArg) =>
    moveTo(arg.event.id, arg.event.start, arg.event.allDay, arg.revert);

  const onEventResize = (arg: EventResizeDoneArg) =>
    moveTo(arg.event.id, arg.event.start, arg.event.allDay, arg.revert);

  const switchView = (next: CalendarView) => {
    setView(next);
    calendarApi?.changeView(next);
  };

  if (!snapshot) {
    return (
      <div className="calendar-leaf">
        <div className="empty">Loading calendar…</div>
      </div>
    );
  }

  return (
    <div className="calendar-leaf">
      <div className="calendar-toolbar">
        <div className="view-switch" role="tablist">
          {(
            [
              ["dayGridMonth", "Month"],
              ["timeGridWeek", "Week"],
              ["timeGridDay", "Day"],
              ["listWeek", "Agenda"],
            ] as [CalendarView, string][]
          ).map(([v, label]) => (
            <button key={v} data-active={view === v} onClick={() => switchView(v)} role="tab">
              {label}
            </button>
          ))}
        </div>
        <select
          value={snapshot.path}
          onChange={(e) => mutate({ op: "switch", path: e.target.value })}
          aria-label="Select calendar"
        >
          {snapshot.calendars.map((path) => (
            <option key={path} value={path}>
              {path.split("/").pop()}
            </option>
          ))}
        </select>
      </div>

      <div className="calendar-grid">
        <FullCalendar
          ref={(ref) => {
            const api = ref?.getApi();
            if (api && api !== (calendarApi as unknown)) {
              setCalendarApi({ changeView: (v: string) => api.changeView(v) });
            }
          }}
          plugins={[dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin]}
          initialView={view}
          headerToolbar={{ left: "prev,next today", center: "title", right: "" }}
          height="100%"
          events={fcEvents}
          editable
          selectable
          nowIndicator
          weekNumbers
          dayMaxEvents={3}
          dateClick={onDateClick}
          eventClick={onEventClick}
          eventDrop={onEventDrop}
          eventResize={onEventResize}
        />
      </div>

      {dialog !== null && (
        <div
          className="dialog-backdrop"
          role="presentation"
          onClick={() => setDialog(null)}
          onKeyDown={(e) => e.key === "Escape" && setDialog(null)}
        >
          <div
            className="dialog"
            role="presentation"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <h2>{dialog.mode === "edit" ? "Edit event" : "New event"}</h2>
            <input
              type="text"
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              placeholder="Event title"
            />
            <input
              type={form.allDay ? "date" : "datetime-local"}
              value={form.allDay ? form.date.slice(0, 10) : form.date}
              onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
            />
            <div className="row">
              <input
                id="allday"
                type="checkbox"
                checked={form.allDay}
                onChange={(e) => setForm((f) => ({ ...f, allDay: e.target.checked }))}
              />
              <label htmlFor="allday">All day</label>
            </div>
            <textarea
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="Description (optional)"
            />
            <div className="footer">
              {dialog.mode === "edit" && (
                <button type="button" onClick={deleteEvent}>
                  Delete
                </button>
              )}
              <button
                type="button"
                className="primary"
                disabled={form.title.trim().length === 0}
                onClick={submitDialog}
              >
                {dialog.mode === "edit" ? "Save" : "Create"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
