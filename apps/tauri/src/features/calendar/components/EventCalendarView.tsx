/**
 * EventCalendarView — the `calendar` leaf (core Markdown feature).
 *
 * Ported from the former calendar plugin `ui/App.tsx`: FullCalendar
 * month/week/day/agenda over the `read_calendar`/`save_calendar` model, with
 * the view switch as shadcn `Tabs` and the create/edit form as a shadcn
 * `Dialog`. Colors resolve through `--sat-*` tokens in the colocated CSS —
 * never `App.css`, never hard-coded hex.
 */

import { memo, useEffect, useMemo, useRef, useState } from "react";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import interactionPlugin, {
  type DateClickArg,
  type EventResizeDoneArg,
} from "@fullcalendar/interaction";
import type {
  CalendarApi,
  DateSelectArg,
  EventClickArg,
  EventDropArg,
} from "@fullcalendar/core";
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
import { Checkbox } from "@workspace/ui/components/ui/checkbox";
import { Input } from "@workspace/ui/components/ui/input";
import { Label } from "@workspace/ui/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@workspace/ui/components/ui/tabs";
import { useEventCalendar } from "../hooks/useEventCalendar";
import {
  addEvent,
  createEvent,
  deleteEvent,
  editEvent,
  isDone,
  moveEvent,
  setColor,
  setDone,
  visibleEvents,
} from "../lib/events";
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
  endDate: string;
  allDay: boolean;
  description: string;
  color: string | undefined;
}

const EMPTY_FORM: EventForm = {
  title: "",
  date: "",
  endDate: "",
  allDay: false,
  description: "",
  color: undefined,
};

/** Event chips paint `--sat-*` tokens, never raw hex (ADR-002). */
const COLORS: { id: string; label: string; token: string }[] = [
  { id: "accent", label: "Accent", token: "var(--sat-accent-primary)" },
  { id: "teal", label: "Teal", token: "var(--sat-state-success, #3ba55c)" },
  { id: "rose", label: "Rose", token: "var(--sat-state-danger, #d9534f)" },
  { id: "amber", label: "Amber", token: "var(--sat-state-warning, #d9a441)" },
  { id: "violet", label: "Violet", token: "var(--sat-state-info, #8b7fd4)" },
];

function colorToken(id: string | undefined): string | undefined {
  return COLORS.find((c) => c.id === id)?.token;
}

const pad2 = (n: number): string => String(n).padStart(2, "0");


export const EventCalendarView = memo(function EventCalendarView({ tab }: LeafProps) {
  const { model, isLoaded, applyMutation } = useEventCalendar({ tab });
  const apiRef = useRef<CalendarApi | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [view, setView] = useState<ViewId>("dayGridMonth");
  const [dialog, setDialog] = useState<
    | { mode: "create"; date: string }
    | { mode: "edit"; event: CalendarEvent }
    | null
  >(null);
  const [form, setForm] = useState<EventForm>(EMPTY_FORM);
  const [query, setQuery] = useState("");
  const [hideDone, setHideDone] = useState(false);

  const fcEvents = useMemo(() => {
    if (!model) return [];
    return visibleEvents(model, query, hideDone).map((e) => ({
      id: e.uid,
      title: e.title,
      start: e.start,
      end: e.end,
      allDay: e.allDay,
      classNames: isDone(e) ? ["event-calendar-done"] : [],
      backgroundColor: colorToken(e.color),
      borderColor: colorToken(e.color),
      extendedProps: { description: e.description ?? "", done: isDone(e) },
    }));
  }, [model, query, hideDone]);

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

  const openCreate = (date: string, timed: boolean, endDate?: string) => {
    setForm({
      ...EMPTY_FORM,
      date: timed ? date.slice(0, 16) : `${date.slice(0, 10)}T09:00`,
      endDate: endDate ? endDate.slice(0, 16) : "",
      allDay: !timed,
    });
    setDialog({ mode: "create", date });
  };
  const openEdit = (event: CalendarEvent) => {
    setForm({
      title: event.title,
      date: event.start.length >= 16 ? event.start.slice(0, 16) : event.start,
      endDate: event.end
        ? event.end.length >= 16
          ? event.end.slice(0, 16)
          : event.end
        : "",
      allDay: event.allDay,
      description: event.description ?? "",
      color: event.color,
    });
    setDialog({ mode: "edit", event });
  };

  const submitDialog = () => {
    if (!dialog || form.title.trim().length === 0) return;
    const toIso = (value: string) =>
      form.allDay
        ? value.slice(0, 10)
        : value.length === 16
          ? `${value}:00`
          : value;
    const start = toIso(form.date);
    const end = form.endDate ? toIso(form.endDate) : undefined;
    if (dialog.mode === "edit") {
      const uid = dialog.event.uid;
      const status = isDone(dialog.event) ? "COMPLETED" : dialog.event.status;
      applyMutation((m) =>
        editEvent(m, uid, {
          title: form.title.trim(),
          start,
          end,
          allDay: form.allDay,
          description: form.description,
        }),
      );
      applyMutation((m) => setColor(m, uid, form.color));
      if (status) applyMutation((m) => setDone(m, uid, status === "COMPLETED"));
    } else {
      applyMutation((m) =>
        addEvent(
          m,
          createEvent({
            title: form.title.trim(),
            start,
            end,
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

  // Google/Notion muscle memory: T today, M/W/D/A views, arrows navigate,
  // N new event, H toggle hide-completed, / focuses search.
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA)$/.test(target.tagName)) return;
      if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
      const api = apiRef.current;
      switch (ev.key) {
        case "t":
          api?.today();
          break;
        case "m":
          switchView("dayGridMonth");
          break;
        case "w":
          switchView("timeGridWeek");
          break;
        case "d":
          switchView("timeGridDay");
          break;
        case "a":
          switchView("listWeek");
          break;
        case "ArrowLeft":
          api?.prev();
          break;
        case "ArrowRight":
          api?.next();
          break;
        case "n":
          openCreate(api?.view.currentStart.toISOString() ?? "", true);
          break;
        case "h":
          setHideDone((v) => !v);
          break;
        case "/":
          ev.preventDefault();
          searchRef.current?.focus();
          break;
        default:
          return;
      }
      ev.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // switchView is stable enough (only touches the ref + local state).
  }, []);

  const onSelectRange = (arg: DateSelectArg) => {
    openCreate(
      arg.startStr.length >= 16 ? arg.startStr.slice(0, 16) : arg.startStr,
      arg.allDay,
      arg.endStr,
    );
  };

  return (
    <div className="event-calendar-leaf">
      <div className="event-calendar-bar">
        <Input
          ref={searchRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter events…  (/)"
          className="event-calendar-filter"
          aria-label="Filter events"
        />
        <div className="event-calendar-hide-done">
          <Checkbox.Root
            checked={hideDone}
            onCheckedChange={(v: boolean) => setHideDone(v)}
            aria-label="Hide completed events"
          >
            <Checkbox.Indicator />
          </Checkbox.Root>
          Hide done
        </div>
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
          select={onSelectRange}
          selectMirror={false}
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
            <Label htmlFor="event-end">Ends</Label>
            <Input
              id="event-end"
              type={form.allDay ? "date" : "datetime-local"}
              value={form.allDay ? form.endDate.slice(0, 10) : form.endDate}
              onChange={(e) => setForm((f) => ({ ...f, endDate: e.target.value }))}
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
            <Label>Color</Label>
            <div className="event-calendar-colors">
              {COLORS.map((c) => (
                <Button
                  key={c.id}
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="event-calendar-swatch"
                  style={{ background: c.token }}
                  data-active={form.color === c.id}
                  aria-label={c.label}
                  aria-pressed={form.color === c.id}
                  onClick={() =>
                    setForm((f) => ({
                      ...f,
                      color: f.color === c.id ? undefined : c.id,
                    }))
                  }
                />
              ))}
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
              <Button
                variant="secondary"
                onClick={() => {
                  if (dialog) {
                    const uid = dialog.event.uid;
                    applyMutation((m) =>
                      setDone(m, uid, !isDone(dialog.event)),
                    );
                  }
                }}
              >
                {dialog.event && isDone(dialog.event)
                  ? "Mark not done"
                  : "Mark done"}
              </Button>
            )}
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
