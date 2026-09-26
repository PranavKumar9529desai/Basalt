import { IconChevronDown } from "@tabler/icons-react";
import { Badge } from "@workspace/ui/components/ui/badge";
import { Button } from "@workspace/ui/components/ui/button";
import { Calendar } from "@workspace/ui/components/ui/calendar";
import { Dialog, DialogFooter } from "@workspace/ui/components/ui/dialog";
import { DialogFrame } from "@workspace/ui/components/ui/dialog-frame";
import { Input } from "@workspace/ui/components/ui/input";
import { Select } from "@workspace/ui/components/ui/select";
import { Switch } from "@workspace/ui/components/ui/switch";
import { Textarea } from "@workspace/ui/components/ui/textarea";
import type { LeafProps } from "@workspace/views";
import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useState } from "react";
import type { PluginEventMessage } from "../features/plugins/types";
import { pluginEventBus } from "./pluginEventBus";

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

export interface CalendarLeafHostProps extends LeafProps {
  leafType: string;
  pluginId: string;
}

const MUTATE_EVENT = "basalt.calendar:ui:mutate";
const REQUEST_EVENT = "basalt.calendar:ui:request";

interface EventForm {
  title: string;
  date: string;
  allDay: boolean;
  description: string;
}

/**
 * CalendarLeafHost — month-grid renderer for the calendar guest leaf (ADR-057).
 *
 * Same channel protocol as PluginLeafHost (`<plugin-id>:leaf:<leaf-type>`),
 * but renders a real month grid over the shadcn Calendar (react-day-picker,
 * already in the tree) instead of JSON debug. Move is click-to-select then
 * click-the-target-day (HTML5 DnD is blocked in WebKitGTK — same reason
 * kanban uses pointer sensors; a full dnd-kit grid is revisit-only-if-needed).
 */
export function CalendarLeafHost({ tab, pluginId }: CalendarLeafHostProps) {
  const [snapshot, setSnapshot] = useState<CalendarLeafSnapshot | null>(null);
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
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
    const channel1 = `${pluginId}:leaf:calendar`;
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
  }, [pluginId, tab.id]);

  const mutate = useCallback((payload: unknown) => {
    pluginEventBus.emit(MUTATE_EVENT, payload);
  }, []);

  const eventsByDay: Record<string, CalendarLeafEvent[]> = {};
  for (const e of snapshot?.events ?? []) {
    (eventsByDay[e.start.slice(0, 10)] ??= []).push(e);
  }

  const clickDay = (date: Date) => {
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    const selected =
      selectedUid != null
        ? (snapshot?.events ?? []).find((e) => e.uid === selectedUid) ?? null
        : null;
    if (selected) {
      // Click-to-move: keep the wall-clock time, repoint the date.
      const time = selected.allDay ? "" : `T${selected.start.slice(11, 19)}`;
      mutate({
        op: "move",
        path: snapshot?.path,
        uid: selected.uid,
        start: `${key}${time}`,
      });
      setSelectedUid(null);
      return;
    }
    setForm({ title: "", date: `${key}T09:00`, allDay: false, description: "" });
    setDialog({ mode: "create", date: key });
  };

  const openEdit = (event: CalendarLeafEvent) => {
    setForm({
      title: event.title,
      date: event.start.length >= 16 ? event.start.slice(0, 16) : event.start,
      allDay: event.allDay,
      description: event.description ?? "",
    });
    setDialog({ mode: "edit", event });
  };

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

  return (
    <div className="flex h-full w-full flex-col bg-[var(--sat-surface-1)] text-[var(--sat-text-primary)] overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-4 py-2 border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-medium truncate">
            {tab.title || tab.path}
          </span>
          <Badge
            variant="outline"
            className="border-[var(--sat-layout-border)] text-[10px] text-[var(--sat-text-muted)] px-1.5 py-0"
          >
            calendar
          </Badge>
          {selectedUid != null && (
            <span className="text-[11px] text-[var(--sat-text-muted)]">
              Click a day to move the selected event
            </span>
          )}
        </div>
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

      <div className="flex-1 overflow-auto p-3">
        <Calendar
          mode="single"
          month={month}
          onMonthChange={setMonth}
          onSelect={(day) => {
            if (day) clickDay(day);
          }}
          selected={undefined}
          className="w-full p-0"
          classNames={{
            root: "w-full",
            months: "w-full",
            month: "w-full",
            week: "flex w-full mt-1",
            day: "flex-1 min-h-20 p-0",
          }}
          components={{
            DayButton: ({ day, ...buttonProps }) => {
              const key = `${day.date.getFullYear()}-${String(day.date.getMonth() + 1).padStart(2, "0")}-${String(day.date.getDate()).padStart(2, "0")}`;
              const dayEvents = eventsByDay[key] ?? [];
              return (
                <div className="flex w-full flex-col items-stretch gap-0.5 rounded-md border border-[var(--sat-layout-border)] p-1">
                  {/* oxlint-disable-next-line basalt/no-raw-button-in-apps -- day-grid cell chrome (exempt: per-day event stack, not a shadcn action) */}
                  <button
                    {...buttonProps}
                    type="button"
                    className="text-xs text-[var(--sat-text-secondary)] text-left"
                  >
                    {day.date.getDate()}
                  </button>
                  {dayEvents.slice(0, 3).map((e) => (
                    <Button
                      key={e.uid}
                      type="button"
                      variant="sat-ghost"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        if (selectedUid === e.uid) setSelectedUid(null);
                        else setSelectedUid(e.uid);
                      }}
                      onDoubleClick={(ev) => {
                        ev.stopPropagation();
                        openEdit(e);
                      }}
                      className={`h-auto justify-start truncate rounded px-1 py-0.5 text-left text-[11px] font-normal ${
                        selectedUid === e.uid
                          ? "bg-[var(--sat-accent-primary)] text-white hover:opacity-90"
                          : "bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)] hover:bg-[var(--sat-state-hover)]"
                      }`}
                      title={`${e.title} (click to select, double-click to edit)`}
                    >
                      {e.allDay ? e.title : `${e.start.slice(11, 16)} ${e.title}`}
                    </Button>
                  ))}
                  {dayEvents.length > 3 && (
                    <span className="text-[10px] text-[var(--sat-text-muted)]">
                      +{dayEvents.length - 3} more
                    </span>
                  )}
                </div>
              );
            },
          }}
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
