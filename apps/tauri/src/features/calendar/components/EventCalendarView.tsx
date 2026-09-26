/**
 * EventCalendarView — the `calendar` leaf (core Markdown feature).
 *
 * Ported from the former calendar plugin `ui/App.tsx`: FullCalendar
 * month/week/day/agenda over the `read_calendar`/`save_calendar` model, with
 * the view switch as shadcn `Tabs` and the create/edit form as a shadcn
 * `Dialog`. Colors resolve through `--sat-*` tokens in the colocated CSS —
 * never `App.css`, never hard-coded hex.
 */

import { memo, useMemo, useRef, useState } from "react";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import interactionPlugin, {
  type DateClickArg,
  type EventResizeDoneArg,
} from "@fullcalendar/interaction";
import type { CalendarApi, EventClickArg, EventDropArg } from "@fullcalendar/core";
import listPlugin from "@fullcalendar/list";
import timeGridPlugin from "@fullcalendar/timegrid";
import type { LeafProps } from "@workspace/views";
import { Button } from "@workspace/ui/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/ui/dialog";
import { Input } from "@workspace/ui/components/ui/input";
import { Label } from "@workspace/ui/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@workspace/ui/components/ui/tabs";
import { useEventCalendar } from "../hooks/useEventCalendar";
import { addEvent, createEvent, deleteEvent, editEvent, moveEvent } from "../lib/events";
import type { CalendarEvent } from "../types";
type ViewId = "dayGridMonth" | "timeGridWeek" | "timeGridDay" | "listWeek";

const VIEW_TABS: { id: ViewId; label: string }[] = [
  { id: "dayGridMonth", label: "Month" },
  { id: "timeGridWeek", label: "Week" },
  { id: "timeGridDay", label: "Day" },
  { id: "listWeek", label: "Agenda" },
];

interface EventForm {
  title: string;
  date: string;
  allDay: boolean;
  description: string;
}

const pad2 = (n: number): string => String(n).padStart(2, "0");


export const EventCalendarView = memo(function EventCalendarView({ tab }: LeafProps) {
  const { model, isLoaded, applyMutation } = useEventCalendar({ tab });
  const apiRef = useRef<CalendarApi | null>(null);
  const [view, setView] = useState<ViewId>("dayGridMonth");
  const [dialog, setDialog] = useState<
    | { mode: "create"; date: string }
    | { mode: "edit"; event: CalendarEvent }
    | null
  >(null);
  const [form, setForm] = useState<EventForm>({
    title: "",
    date: "",
    allDay: false,
    description: "",
  });

  const fcEvents = useMemo(
    () =>
      (model?.events ?? []).map((e) => ({
        id: e.uid,
        title: e.title,
        start: e.start,
        end: e.end,
        allDay: e.allDay,
        extendedProps: { description: e.description ?? "" },
      })),
    [model],
  );

  if (!isLoaded) {
    return (
      <div className="event-calendar-leaf">
        <div className="event-calendar-empty">Loading calendar…</div>
      </div>
    );
  }

  if (!model) {
    return (
      <div className="event-calendar-leaf">
        <div className="event-calendar-empty">Couldn&apos;t load this calendar.</div>
      </div>
    );
  }

  const openCreate = (date: string, timed: boolean) => {
    setForm({
      title: "",
      date: timed ? date.slice(0, 16) : `${date.slice(0, 10)}T09:00`,
      allDay: !timed,
      description: "",
    });
    setDialog({ mode: "create", date });
  };
  const openEdit = (event: CalendarEvent) => {
    setForm({
      title: event.title,
      date: event.start.length >= 16 ? event.start.slice(0, 16) : event.start,
      allDay: event.allDay,
      description: event.description ?? "",
    });
    setDialog({ mode: "edit", event });
  };

  const submitDialog = () => {
    if (!dialog || form.title.trim().length === 0) return;
    const start =
      form.allDay ? form.date.slice(0, 10) : form.date.length === 16 ? `${form.date}:00` : form.date;
    if (dialog.mode === "edit") {
      const uid = dialog.event.uid;
      applyMutation((m) =>
        editEvent(m, uid, {
          title: form.title.trim(),
          start,
          allDay: form.allDay,
          description: form.description,
        }),
      );
    } else {
      applyMutation((m) =>
        addEvent(
          m,
          createEvent({
            title: form.title.trim(),
            start,
            allDay: form.allDay,
            description: form.description,
          }),
        ),
      );
    }
    setDialog(null);
  };

  const handleDelete = () => {
    if (!dialog || dialog.mode !== "edit") return;
    const uid = dialog.event.uid;
    applyMutation((m) => deleteEvent(m, uid));
    setDialog(null);
  };

  const onDateClick = (arg: DateClickArg) => {
    openCreate(
      arg.dateStr.length >= 16 ? arg.dateStr.slice(0, 16) : arg.dateStr,
      !arg.allDay,
    );
  };

  const onEventClick = (arg: EventClickArg) => {
    const found = model.events.find((e) => e.uid === arg.event.id);
    if (found) openEdit(found);
  };
  const moveTo = (id: string, start: Date | null, allDay: boolean, revert: () => void) => {
    if (!start) return revert();
    const day = `${start.getFullYear()}-${pad2(start.getMonth() + 1)}-${pad2(start.getDate())}`;
    const next = allDay
      ? day
      : `${day}T${pad2(start.getHours())}:${pad2(start.getMinutes())}:00`;
    applyMutation((m) => moveEvent(m, id, { start: next }));
  };
  const onEventDrop = (arg: EventDropArg | EventResizeDoneArg) =>
    moveTo(arg.event.id, arg.event.start, arg.event.allDay, arg.revert);

  const switchView = (next: ViewId) => {
    setView(next);
    apiRef.current?.changeView(next);
  };

  return (
    <div className="event-calendar-leaf">
      <div className="event-calendar-bar">
        <Tabs value={view} onValueChange={(v) => switchView(v as ViewId)}>
          <TabsList>
            {VIEW_TABS.map((t) => (
              <TabsTrigger key={t.id} value={t.id}>
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>
      <div className="event-calendar-grid">
        <FullCalendar
          ref={(ref: { getApi: () => CalendarApi } | null) => {
            apiRef.current = ref?.getApi() ?? null;
          }}
          plugins={[dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin]}
          initialView="dayGridMonth"
          headerToolbar={{
            left: "prev,next today",
            center: "title",
            right: "",
          }}
          buttonText={{
            dayGridMonth: "Month",
            timeGridWeek: "Week",
            timeGridDay: "Day",
            listWeek: "Agenda",
          }}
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
      </div>

      <Dialog open={dialog !== null} onOpenChange={(open) => !open && setDialog(null)}>
        <DialogContent aria-label={dialog?.mode === "edit" ? "Edit event" : "New event"}>
          <DialogHeader>
            <DialogTitle>{dialog?.mode === "edit" ? "Edit event" : "New event"}</DialogTitle>
          </DialogHeader>
          <div className="event-calendar-form">
            <Label htmlFor="event-title">Title</Label>
            <Input
              id="event-title"
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              placeholder="Event title"
            />
            <Label htmlFor="event-date">Date</Label>
            <Input
              id="event-date"
              type={form.allDay ? "date" : "datetime-local"}
              value={form.allDay ? form.date.slice(0, 10) : form.date}
              onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
            />
            <div className="event-calendar-row">
              <input
                id="event-allday"
                type="checkbox"
                checked={form.allDay}
                onChange={(e) => setForm((f) => ({ ...f, allDay: e.target.checked }))}
              />
              <Label htmlFor="event-allday">All day</Label>
            </div>
            <Label htmlFor="event-description">Description</Label>
            <textarea
              id="event-description"
              className="event-calendar-textarea"
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="Description (optional)"
            />
          </div>
          <DialogFooter>
            {dialog?.mode === "edit" && (
              <Button variant="destructive" onClick={handleDelete}>
                Delete
              </Button>
            )}
            <Button disabled={form.title.trim().length === 0} onClick={submitDialog}>
              {dialog?.mode === "edit" ? "Save" : "Create"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
});
