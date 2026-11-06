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
import { useEventListener } from "@workspace/utils";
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
import type { ViewProps } from "@workspace/views";
import { Checkbox } from "@workspace/ui/components/ui/checkbox";
import { Input } from "@workspace/ui/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@workspace/ui/components/ui/tabs";
import {
  EMPTY_FORM,
  EventFormDialog,
  EVENT_COLORS,
  type EventDialogTarget,
  type EventFormState,
} from "./EventFormDialog";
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

const VIEW_BY_KEY: Record<string, ViewId> = {
  m: "dayGridMonth",
  w: "timeGridWeek",
  d: "timeGridDay",
  a: "listWeek",
};

function colorToken(id: string | undefined): string | undefined {
  return EVENT_COLORS.find((c) => c.id === id)?.token;
}

const pad2 = (n: number): string => String(n).padStart(2, "0");

/** `2026-09-26T10:00:00` -> `2026-09-26T10:00` for `<input type=datetime-local>`. */
const toLocalInput = (iso: string): string =>
  iso.length >= 16 ? iso.slice(0, 16) : iso;

/** `<input type=datetime-local>` back to the model's ISO shape. */
const fromLocalInput = (value: string, allDay: boolean): string =>
  allDay ? value.slice(0, 10) : value.length === 16 ? `${value}:00` : value;

const toLocalDay = (d: Date): string =>
  `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

const toLocalDateTime = (d: Date): string =>
  `${toLocalDay(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;

export const EventCalendarView = memo(function EventCalendarView({
  tab,
}: ViewProps) {
  const { model, isLoaded, applyMutation } = useEventCalendar({ tab });
  const apiRef = useRef<CalendarApi | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [view, setView] = useState<ViewId>("dayGridMonth");
  const [dialog, setDialog] = useState<EventDialogTarget>(null);
  const [form, setForm] = useState<EventFormState>(EMPTY_FORM);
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
        <div className="event-calendar-empty">
          Couldn&apos;t load this calendar.
        </div>
      </div>
    );
  }

  const openCreate = (date: string, timed: boolean, endDate?: string) => {
    setForm({
      ...EMPTY_FORM,
      date: timed ? toLocalInput(date) : `${date.slice(0, 10)}T09:00`,
      endDate: endDate ? toLocalInput(endDate) : "",
      allDay: !timed,
    });
    setDialog({ mode: "create" });
  };
  const openEdit = (event: CalendarEvent) => {
    setForm({
      title: event.title,
      date: toLocalInput(event.start),
      endDate: event.end ? toLocalInput(event.end) : "",
      allDay: event.allDay,
      description: event.description ?? "",
      color: event.color,
    });
    setDialog({ mode: "edit", event });
  };

  const submitDialog = () => {
    if (!dialog || form.title.trim().length === 0) return;
    const start = fromLocalInput(form.date, form.allDay);
    const end = form.endDate
      ? fromLocalInput(form.endDate, form.allDay)
      : undefined;
    if (dialog.mode === "edit") {
      const uid = dialog.event.uid;
      applyMutation((m) =>
        setColor(
          editEvent(m, uid, {
            title: form.title.trim(),
            start,
            end,
            allDay: form.allDay,
            description: form.description,
          }),
          uid,
          form.color,
        ),
      );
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

  const handleToggleDone = () => {
    if (dialog?.mode !== "edit") return;
    const { event } = dialog;
    applyMutation((m) => setDone(m, event.uid, !isDone(event)));
  };

  const handleDelete = () => {
    if (!dialog || dialog.mode !== "edit") return;
    const uid = dialog.event.uid;
    applyMutation((m) => deleteEvent(m, uid));
    setDialog(null);
  };

  const onDateClick = (arg: DateClickArg) => {
    openCreate(arg.dateStr, !arg.allDay);
  };

  const onEventClick = (arg: EventClickArg) => {
    const found = model.events.find((e) => e.uid === arg.event.id);
    if (found) openEdit(found);
  };
  const moveTo = (arg: EventDropArg | EventResizeDoneArg) => {
    const { id, start, end, allDay } = arg.event;
    if (!start) return arg.revert();
    const shape = (d: Date) => (allDay ? toLocalDay(d) : toLocalDateTime(d));
    applyMutation((m) =>
      moveEvent(m, id, {
        start: shape(start),
        end: end ? shape(end) : undefined,
      }),
    );
  };
  const onEventDrop = (arg: EventDropArg | EventResizeDoneArg) => moveTo(arg);

  const switchView = (next: ViewId) => {
    setView(next);
    apiRef.current?.changeView(next);
  };

  // Google/Notion muscle memory: T today, M/W/D/A views, arrows navigate,
  // N new event, H toggle hide-completed, / focuses search.
  // Reader sees the latest handlers through useEffectEvent inside the hook, so
  // this subscription is established once.
  useEventListener<KeyboardEvent>(
    typeof document === "undefined" ? null : document,
    "keydown",
    (ev) => {
      const target = ev.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA)$/.test(target.tagName)) return;
      if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
      const api = apiRef.current;
      const nextView = VIEW_BY_KEY[ev.key];
      if (nextView) {
        switchView(nextView);
      } else {
        switch (ev.key) {
          case "t":
            api?.today();
            break;
          case "ArrowLeft":
            api?.prev();
            break;
          case "ArrowRight":
            api?.next();
            break;
          case "n":
            openCreate(
              toLocalDateTime(api?.view.currentStart ?? new Date()),
              true,
            );
            break;
          case "/":
            searchRef.current?.focus();
            break;
          case "h":
            setHideDone((v) => !v);
            break;
          default:
            return;
        }
      }
      ev.preventDefault();
    },
  );

  const onSelectRange = (arg: DateSelectArg) => {
    openCreate(arg.startStr, arg.allDay, arg.endStr);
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
          plugins={[
            dayGridPlugin,
            timeGridPlugin,
            listPlugin,
            interactionPlugin,
          ]}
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
          eventClick={onEventClick}
          eventDrop={onEventDrop}
          eventResize={onEventDrop}
        />
      </div>

      <EventFormDialog
        dialog={dialog}
        form={form}
        setForm={setForm}
        onSubmit={submitDialog}
        onDelete={handleDelete}
        onToggleDone={handleToggleDone}
        onClose={() => setDialog(null)}
      />
    </div>
  );
});
