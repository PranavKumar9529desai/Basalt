import { IconChevronDown } from "@tabler/icons-react";
import type { EventClickArg, EventDropArg } from "@fullcalendar/core";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import interactionPlugin, {
  type DateClickArg,
  type EventResizeDoneArg,
} from "@fullcalendar/interaction";
import listPlugin from "@fullcalendar/list";
import timeGridPlugin from "@fullcalendar/timegrid";
import { Button } from "@workspace/ui/components/ui/button";
import { Dialog, DialogFooter } from "@workspace/ui/components/ui/dialog";
import { DialogFrame } from "@workspace/ui/components/ui/dialog-frame";
import { Input } from "@workspace/ui/components/ui/input";
import { Select } from "@workspace/ui/components/ui/select";
import { Switch } from "@workspace/ui/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@workspace/ui/components/ui/tabs";
import { Textarea } from "@workspace/ui/components/ui/textarea";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import type { PluginEventMessage } from "../features/plugins/types";
import { pluginEventBus } from "./pluginEventBus";
import type { PluginLeafHostProps } from "./PluginLeafHost";
import "./CalendarLeafHost.css";

export interface CalendarLeafEvent {
  uid: string;
  title: string;
  start: string;
  end?: string;
  allDay: boolean;
  description?: string;
}

export interface CalendarLeafSnapshot {
  path: string;
  calendars: string[];
  events: CalendarLeafEvent[];
}

const MUTATE_EVENT = "basalt.calendar:ui:mutate";
const REQUEST_EVENT = "basalt.calendar:ui:request";

type CalendarView = "dayGridMonth" | "timeGridWeek" | "timeGridDay" | "listWeek";

interface EventForm {
  title: string;
  date: string;
  allDay: boolean;
  description: string;
}

/**
 * CalendarLeafHost — Google-Calendar-like month/week/day renderer for the
 * calendar guest leaf (ADR-057). FullCalendar v6 (MIT) owns the grid,
 * drag-drop, resize, and time axes; all colors ride `--sat-*` tokens so the
 * grid follows the app theme. Same channel protocol as PluginLeafHost.
 */
export function CalendarLeafHost({ tab, leafType, pluginId }: PluginLeafHostProps) {
  const [snapshot, setSnapshot] = useState<CalendarLeafSnapshot | null>(null);
  const [view, setView] = useState<CalendarView>("dayGridMonth");
  const calendarRef = useRef<FullCalendar | null>(null);
  const [dialog, setDialog] = useState<
    | { mode: "create"; date: string }
    | { mode: "edit"; event: CalendarLeafEvent }
    | null
  >(null);
  const [form, setForm] = useState<EventForm>({
    title: "",
    date: "",
    allDay: false,
    description: "",
  });

  useEffect(() => {
    let unlistenFn: (() => void) | null = null;
    const channel1 = `${pluginId}:leaf:${leafType}`;
    const channel2 = `${pluginId}:leaf:${tab.id}`;
    const channel3 = `${pluginId}:state`;

    listen<PluginEventMessage>("plugin://event", (event) => {
      if (event.payload.pluginId === pluginId) {
        if (
          event.payload.name === channel1 ||
          event.payload.name === channel2 ||
          event.payload.name === channel3
        ) {
          try {
            setSnapshot(JSON.parse(event.payload.payload));
          } catch {
            // Keep last good state on malformed payloads.
          }
        }
      }
    })
      .then((unlisten) => {
        unlistenFn = unlisten;
      })
      .catch(() => {});

    // Ask the guest for a fresh snapshot — covers the race where the guest
    // emitted before this leaf mounted.
    pluginEventBus.emit(REQUEST_EVENT, "");
    return () => {
      if (unlistenFn) unlistenFn();
    };
  }, [pluginId, leafType, tab.id]);

  const mutate = useCallback((payload: unknown) => {
    pluginEventBus.emit(MUTATE_EVENT, payload);
  }, []);

  const fcEvents = useMemo(
    () =>
      (snapshot?.events ?? []).map((e) => ({
        id: e.uid,
        title: e.title,
        start: e.start,
        end: e.end,
        allDay: e.allDay,
        extendedProps: { description: e.description ?? "" },
      })),
    [snapshot],
  );

  const openCreate = useCallback((date: string, timed: boolean) => {
    setForm({
      title: "",
      date: timed ? date.slice(0, 16) : `${date.slice(0, 10)}T09:00`,
      allDay: !timed,
      description: "",
    });
    setDialog({ mode: "create", date });
  }, []);

  const openEdit = useCallback((event: CalendarLeafEvent) => {
    setForm({
      title: event.title,
      date: event.start.length >= 16 ? event.start.slice(0, 16) : event.start,
      allDay: event.allDay,
      description: event.description ?? "",
    });
    setDialog({ mode: "edit", event });
  }, []);

  const submitDialog = () => {
    if (!snapshot || !dialog || form.title.trim().length === 0) return;
    const start = form.allDay
      ? form.date.slice(0, 10)
      : form.date.length === 16
        ? `${form.date}:00`
        : form.date;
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

  const onDateClick = useCallback(
    (arg: DateClickArg) => {
      openCreate(arg.dateStr.length >= 16 ? arg.dateStr.slice(0, 16) : arg.dateStr, !arg.allDay);
    },
    [openCreate],
  );

  const onEventClick = useCallback(
    (arg: EventClickArg) => {
      const found = (snapshot?.events ?? []).find((e) => e.uid === arg.event.id);
      if (found) openEdit(found);
    },
    [snapshot, openEdit],
  );

  const moveTo = useCallback(
    (id: string, start: Date | null, allDay: boolean, revert: () => void) => {
      if (!start) return revert();
      const pad = (n: number) => String(n).padStart(2, "0");
      const next = allDay
        ? `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`
        : `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}T${pad(start.getHours())}:${pad(start.getMinutes())}:00`;
      mutate({ op: "move", path: snapshot?.path, uid: id, start: next });
    },
    [snapshot, mutate],
  );

  const onEventDrop = useCallback(
    (arg: EventDropArg) => moveTo(arg.event.id, arg.event.start, arg.event.allDay, arg.revert),
    [moveTo],
  );

  const onEventResize = useCallback(
    (arg: EventResizeDoneArg) =>
      moveTo(arg.event.id, arg.event.start, arg.event.allDay, arg.revert),
    [moveTo],
  );

  const switchView = (next: CalendarView) => {
    setView(next);
    calendarRef.current?.getApi().changeView(next);
  };

  return (
    <div className="calendar-leaf flex h-full w-full flex-col bg-[var(--sat-surface-1)] text-[var(--sat-text-primary)] overflow-hidden">
      <div className="flex items-center justify-end gap-2 px-4 py-2 border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)]">
        <Tabs value={view} onValueChange={(v) => v && switchView(v as CalendarView)} className="mr-auto">
          <TabsList className="h-7">
            <TabsTrigger value="dayGridMonth" className="px-2 py-0.5 text-xs">
              Month
            </TabsTrigger>
            <TabsTrigger value="timeGridWeek" className="px-2 py-0.5 text-xs">
              Week
            </TabsTrigger>
            <TabsTrigger value="timeGridDay" className="px-2 py-0.5 text-xs">
              Day
            </TabsTrigger>
            <TabsTrigger value="listWeek" className="px-2 py-0.5 text-xs">
              Agenda
            </TabsTrigger>
          </TabsList>
        </Tabs>
        <Select.Root
          value={snapshot?.path ?? ""}
          onValueChange={(path) => {
            if (path !== null) mutate({ op: "switch", path });
          }}
        >
          <Select.Trigger className="w-44 h-7 text-xs">
            <Select.Value placeholder="Select calendar" />
            <Select.Icon>
              <IconChevronDown size={12} />
            </Select.Icon>
          </Select.Trigger>
          <Select.Portal>
            <Select.Positioner sideOffset={4} align="start">
              <Select.Popup>
                <Select.List>
                  {(snapshot?.calendars ?? []).map((path) => (
                    <Select.Item key={path} value={path}>
                      <Select.ItemText>{path.split("/").pop()}</Select.ItemText>
                    </Select.Item>
                  ))}
                </Select.List>
              </Select.Popup>
            </Select.Positioner>
          </Select.Portal>
        </Select.Root>
      </div>

      <div className="flex-1 min-h-0 overflow-auto">
        <FullCalendar
          ref={calendarRef}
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

      <Dialog open={dialog !== null} onOpenChange={(open) => !open && setDialog(null)}>
        <DialogFrame title={dialog?.mode === "edit" ? "Edit event" : "New event"}>
          <div className="flex flex-col gap-3 py-2">
            <Input
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              placeholder="Event title"
            />
            <div className="flex items-center gap-2">
              <Input
                type={form.allDay ? "date" : "datetime-local"}
                value={form.allDay ? form.date.slice(0, 10) : form.date}
                onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
              />
            </div>
            <div className="flex items-center gap-2 text-xs text-[var(--sat-text-secondary)]">
              <Switch.Root
                id="calendar-event-allday"
                checked={form.allDay}
                onCheckedChange={(v) => setForm((f) => ({ ...f, allDay: v }))}
              >
                <Switch.Thumb />
              </Switch.Root>
              <label htmlFor="calendar-event-allday">All day</label>
            </div>
            <Textarea
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="Description (optional)"
            />
            <DialogFooter>
              {dialog?.mode === "edit" && (
                <Button type="button" variant="sat-ghost" onClick={deleteEvent}>
                  Delete
                </Button>
              )}
              <Button
                type="button"
                variant="sat-primary"
                disabled={form.title.trim().length === 0}
                onClick={submitDialog}
              >
                {dialog?.mode === "edit" ? "Save" : "Create"}
              </Button>
            </DialogFooter>
          </div>
        </DialogFrame>
      </Dialog>
    </div>
  );
}
