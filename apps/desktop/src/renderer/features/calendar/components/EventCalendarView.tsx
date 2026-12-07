/**
 * EventCalendarView — the `calendar` leaf (core Markdown feature).
 *
 * Thin UI shell over `useEventCalendar` and `calendarEngine`: FullCalendar
 * month/week/day/agenda over `read_calendar`/`save_calendar`, with the view
 * switch as shadcn `Tabs` and the create/edit form as a shadcn `Dialog`.
 */

import { memo, useEffect, useMemo, useRef, useState } from "react";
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
import { useViewServices, type ViewProps } from "@workspace/views";
import { Button } from "@workspace/ui/components/ui/button";
import { Icon } from "@workspace/ui/components/icons";
import { Input } from "@workspace/ui/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@workspace/ui/components/ui/tabs";
import { useEventCalendar } from "../hooks/useEventCalendar";
import {
  createEventFromDraft,
  deleteEvent,
  draftForCreate,
  draftFromEvent,
  EMPTY_DRAFT,
  formatLocalDateTime,
  moveOrResizeEvent,
  toFullCalendarEvents,
  toggleEventDone,
  updateEventFromDraft,
  type EventDraft,
} from "../lib/calendarEngine";
import { EventFormDialog, type EventDialogTarget } from "./EventFormDialog";
import "./EventCalendarView.css";

type ViewId = "dayGridMonth" | "timeGridWeek" | "timeGridDay" | "listWeek";

const VIEW_TABS: { id: ViewId; label: string }[] = [
  { id: "dayGridMonth", label: "Month" },
  { id: "timeGridWeek", label: "Week" },
  { id: "timeGridDay", label: "Day" },
  { id: "listWeek", label: "Events" },
];

const VIEW_BY_KEY: Record<string, ViewId> = {
  m: "dayGridMonth",
  w: "timeGridWeek",
  d: "timeGridDay",
  a: "listWeek",
};

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return true;
  if (target.isContentEditable || target.closest("[contenteditable='true']")) {
    return true;
  }
  return false;
}

export const EventCalendarView = memo(function EventCalendarView({
  tab,
}: ViewProps) {
  let openNote: ((path: string) => Promise<string | null>) | undefined;
  try {
    openNote = useViewServices().openNote;
  } catch {
    // Services may be omitted in isolated unit tests.
  }

  const { model, isLoaded, applyMutation } = useEventCalendar({ tab });
  const [leafEl, setLeafEl] = useState<HTMLDivElement | null>(null);
  const apiRef = useRef<CalendarApi | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [view, setView] = useState<ViewId>("dayGridMonth");
  const [dialog, setDialog] = useState<EventDialogTarget>(null);
  const [form, setForm] = useState<EventDraft>(EMPTY_DRAFT);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [hideDone, setHideDone] = useState(false);
  const [periodTitle, setPeriodTitle] = useState(() =>
    new Intl.DateTimeFormat(undefined, {
      month: "long",
      year: "numeric",
    }).format(new Date()),
  );

  useEffect(() => {
    if (searchOpen) {
      searchRef.current?.focus();
    }
  }, [searchOpen]);

  const fcEvents = useMemo(() => {
    if (!model) return [];
    return toFullCalendarEvents(model, query, hideDone);
  }, [model, query, hideDone]);

  const editingEvent = useMemo(() => {
    if (!model || dialog?.mode !== "edit") return null;
    return model.events.find((e) => e.uid === dialog.uid) ?? null;
  }, [model, dialog]);

  const openCreate = (dateIso: string, allDay: boolean, endDateIso?: string) => {
    setForm(draftForCreate(dateIso, allDay, endDateIso));
    setDialog({ mode: "create" });
  };

  const switchView = (next: ViewId) => {
    setView(next);
    apiRef.current?.changeView(next);
  };

  // Scope keyboard shortcuts to this leaf container when it owns focus and no
  // dialog or editable surface is active.
  useEventListener<KeyboardEvent>(leafEl, "keydown", (ev) => {
    if (dialog !== null) return;
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (isEditableElement(ev.target)) return;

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
            formatLocalDateTime(api?.view.currentStart ?? new Date()),
            false,
          );
          break;
        case "/":
          setSearchOpen(true);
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
  });

  if (!isLoaded) {
    return (
      <div className="event-calendar-leaf" ref={setLeafEl} tabIndex={-1}>
        <div className="event-calendar-empty sat-type-label">
          Loading calendar…
        </div>
      </div>
    );
  }

  if (!model) {
    return (
      <div className="event-calendar-leaf" ref={setLeafEl} tabIndex={-1}>
        <div className="event-calendar-empty sat-type-label">
          Couldn&apos;t load this calendar.
        </div>
      </div>
    );
  }

  const submitDialog = () => {
    if (!dialog || form.title.trim().length === 0) return;
    if (dialog.mode === "edit") {
      const uid = dialog.uid;
      applyMutation((m) => updateEventFromDraft(m, uid, form));
    } else {
      applyMutation((m) => createEventFromDraft(m, form));
    }
    setDialog(null);
  };

  const handleToggleDone = () => {
    if (dialog?.mode !== "edit") return;
    const uid = dialog.uid;
    applyMutation((m) => toggleEventDone(m, uid));
  };

  const handleDelete = () => {
    if (dialog?.mode !== "edit") return;
    const uid = dialog.uid;
    applyMutation((m) => deleteEvent(m, uid));
    setDialog(null);
  };

  const onDateClick = (arg: DateClickArg) => {
    openCreate(arg.dateStr, arg.allDay);
  };

  const onSelectRange = (arg: DateSelectArg) => {
    openCreate(arg.startStr, arg.allDay, arg.endStr);
  };

  const onEventClick = (arg: EventClickArg) => {
    const found = model.events.find((e) => e.uid === arg.event.id);
    if (!found) return;
    setForm(draftFromEvent(found));
    setDialog({ mode: "edit", uid: found.uid });
  };

  const onMoveOrResize = (arg: EventDropArg | EventResizeDoneArg) => {
    const { id, start, end, allDay } = arg.event;
    if (!start) return arg.revert();
    applyMutation((m) => moveOrResizeEvent(m, id, start, end, allDay));
  };

  return (
    <div
      className="event-calendar-leaf sat-type-body"
      ref={setLeafEl}
      tabIndex={-1}
    >
      <header className="event-calendar-header">
        <div className="event-calendar-header-left">
          <h2 className="event-calendar-title sat-type-title">{periodTitle}</h2>
          <fieldset
            className="event-calendar-nav m-0 p-0"
            aria-label="Calendar navigation"
          >
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              className="event-calendar-nav-btn"
              aria-label="Previous period"
              onClick={() => apiRef.current?.prev()}
            >
              <Icon name="chevron-left" size={14} />
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="event-calendar-nav-btn event-calendar-nav-today"
              onClick={() => apiRef.current?.today()}
            >
              Today
            </Button>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              className="event-calendar-nav-btn"
              aria-label="Next period"
              onClick={() => apiRef.current?.next()}
            >
              <Icon name="chevron-right" size={14} />
            </Button>
          </fieldset>
        </div>

        <div className="event-calendar-header-center">
          <Tabs value={view} onValueChange={(v) => switchView(v as ViewId)}>
            <TabsList className="event-calendar-view-tabs">
              {VIEW_TABS.map((t) => (
                <TabsTrigger
                  key={t.id}
                  value={t.id}
                  className="event-calendar-view-tab"
                >
                  {t.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>

        <div className="event-calendar-header-right">
          {searchOpen || query.length > 0 ? (
            <div className="event-calendar-search">
              <Icon
                name="search"
                size={13}
                className="event-calendar-search-icon"
              />
              <Input
                ref={searchRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onBlur={() => {
                  if (query.length === 0) setSearchOpen(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setQuery("");
                    setSearchOpen(false);
                    leafEl?.focus();
                  }
                }}
                placeholder="Filter…"
                className="event-calendar-filter"
                aria-label="Filter events"
              />
            </div>
          ) : (
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label="Filter events"
              onClick={() => setSearchOpen(true)}
            >
              <Icon name="search" size={14} />
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant={hideDone ? "secondary" : "ghost"}
            aria-pressed={hideDone}
            aria-label="Hide completed events"
            onClick={() => setHideDone((v) => !v)}
          >
            <Icon name={hideDone ? "check" : "checkbox"} size={14} />
            Done
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              openCreate(
                formatLocalDateTime(apiRef.current?.view.currentStart ?? new Date()),
                false,
              )
            }
          >
            <Icon name="plus" size={14} />
            New
          </Button>
        </div>
      </header>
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
          headerToolbar={false}
          datesSet={(arg) => setPeriodTitle(arg.view.title)}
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
          eventDrop={onMoveOrResize}
          eventResize={onMoveOrResize}
        />
      </div>

      <EventFormDialog
        dialog={dialog}
        editingEvent={editingEvent}
        form={form}
        setForm={setForm}
        onSubmit={submitDialog}
        onDelete={handleDelete}
        onToggleDone={handleToggleDone}
        onOpenLinkedNote={
          openNote
            ? (path) => {
                setDialog(null);
                void openNote(path);
              }
            : undefined
        }
        onClose={() => setDialog(null)}
      />
    </div>
  );
});
