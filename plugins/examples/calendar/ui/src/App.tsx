import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import interactionPlugin, {
  type DateClickArg,
  type EventResizeDoneArg,
} from "@fullcalendar/interaction";
import type { CalendarApi, EventClickArg, EventDropArg } from "@fullcalendar/core";
import listPlugin from "@fullcalendar/list";
import timeGridPlugin from "@fullcalendar/timegrid";
import { emit, getSnapshot, subscribe, type Snapshot, type SnapshotEvent } from "./bridge";

function shortName(path: string): string {
  const base = path.split("/").pop() ?? path;
  return base.replace(/\.ics$/i, "");
}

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
  const apiRef = useRef<CalendarApi | null>(null);
  const monthRef = useRef<HTMLInputElement | null>(null);
  const [cursor, setCursor] = useState(() => new Date());
  const [calOpen, setCalOpen] = useState(false);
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
    mutate({
      op: dialog.mode === "edit" ? "edit" : "create",
      path: snapshot.path,
      ...(dialog.mode === "edit" ? { uid: dialog.event.uid } : {}),
      title: form.title.trim(),
      start,
      allDay: form.allDay,
      description: form.description,
    });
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

  const onEventDrop = (arg: EventDropArg | EventResizeDoneArg) =>
    moveTo(arg.event.id, arg.event.start, arg.event.allDay, arg.revert);


  const onGridClick = (e: ReactMouseEvent) => {
    if ((e.target as HTMLElement).closest(".fc-toolbar-title")) {
      monthRef.current?.showPicker();
    }
  };

  const onMonthPick = (value: string) => {
    if (!/^\d{4}-\d{2}$/.test(value)) return;
    apiRef.current?.gotoDate(`${value}-01`);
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
      <div className="calendar-grid" role="presentation" onClick={onGridClick} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") monthRef.current?.showPicker(); }}>
        <FullCalendar
          ref={(ref: { getApi: () => CalendarApi } | null) => {
            apiRef.current = ref?.getApi() ?? null;
          }}
          plugins={[dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin]}
          initialView="dayGridMonth"
          headerToolbar={{
            left: "prev,next today",
            center: "title",
            right: "calendarPicker dayGridMonth,timeGridWeek,timeGridDay,listWeek",
          }}
          buttonText={{
            dayGridMonth: "Month",
            timeGridWeek: "Week",
            timeGridDay: "Day",
            listWeek: "Agenda",
          }}
          customButtons={{
            calendarPicker: {
              // Static label, never re-rendered: the current calendar name
              // lives in the popup header instead. A dynamic `text` prop
              // races FC's toolbar update and renders the label twice
              // ("PersonalPersonal" in the screenshot).
              text: "📅 Calendars",
              click: () => setCalOpen((v) => !v),
            },
          }}
          datesSet={(arg) => setCursor(arg.view.currentStart)}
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
          eventResize={onEventDrop}
        />
        {/* Invisible month/year jump picker, opened by clicking the title. */}
        <input
          ref={monthRef}
          type="month"
          className="month-jump"
          aria-label="Jump to month and year"
          value={`${cursor.getFullYear()}-${pad(cursor.getMonth() + 1)}`}
          onChange={(e) => onMonthPick(e.target.value)}
        />
        {calOpen && (
          <>
            <div className="cal-menu-backdrop" role="presentation" onClick={() => setCalOpen(false)} onKeyDown={(e) => e.key === "Escape" && setCalOpen(false)} />
            <div className="cal-menu" role="menu" aria-label="Select calendar">
              <div className="cal-menu-current" aria-hidden="true">{shortName(snapshot.path)}</div>
              {snapshot.calendars.map((path) => (
                <button
                  key={path}
                  type="button"
                  role="menuitem"
                  data-active={path === snapshot.path}
                  onClick={() => {
                    mutate({ op: "switch", path });
                    setCalOpen(false);
                  }}
                >
                  {shortName(path)}
                </button>
              ))}
            </div>
          </>
        )}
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
