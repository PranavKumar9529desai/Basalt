/**
 * EventCalendarView — the `calendar` leaf (core Markdown feature).
 *
 * Thin UI shell over `useEventCalendar` and `engine`: FullCalendar
 * month/week/day/events over `read_calendar`/`save_calendar`.
 */

import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useEventListener } from "@workspace/utils/react";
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
import { type ViewProps } from "@workspace/views";
import { DocumentConflictBanner, useViewServices } from "@workspace/views/react";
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
} from "../lib/engine";
import {
  EventCalendarHeader,
  type CalendarViewId,
} from "./EventCalendarHeader";
import { EventFormDialog, type EventDialogTarget } from "./EventFormDialog";
import "./EventCalendarView.css";

const VIEW_BY_KEY: Record<string, CalendarViewId> = {
  m: "dayGridMonth",
  w: "timeGridWeek",
  d: "timeGridDay",
  a: "listWeek",
};

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return true;
  return Boolean(
    target.isContentEditable || target.closest("[contenteditable='true']"),
  );
}

/** Remount the calendar surface on doc change to reset transient UI state. */
export const EventCalendarView = memo(function EventCalendarView(props: ViewProps) {
  return (
    <EventCalendarViewContent
      key={`${props.tab.path}:${props.tab.docEpoch ?? 0}`}
      {...props}
    />
  );
});

const EventCalendarViewContent = memo(function EventCalendarViewContent({
  tab,
}: ViewProps) {
  let openNote: ((path: string) => Promise<string | null>) | undefined;
  try {
    openNote = useViewServices().openNote;
  } catch {
    // Services may be omitted in isolated unit tests.
  }

  const {
    model,
    isLoaded,
    hasConflict,
    applyMutation,
    resolveConflictKeepMine,
    resolveConflictReload,
  } = useEventCalendar({ tab });
  const [leafEl, setLeafEl] = useState<HTMLDivElement | null>(null);
  const apiRef = useRef<CalendarApi | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [view, setView] = useState<CalendarViewId>("dayGridMonth");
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
    if (searchOpen) searchRef.current?.focus();
  }, [searchOpen]);

  const fcEvents = useMemo(
    () => (model ? toFullCalendarEvents(model, query, hideDone) : []),
    [model, query, hideDone],
  );

  const editingEvent = useMemo(() => {
    if (!model || dialog?.mode !== "edit") return null;
    return model.events.find((e) => e.uid === dialog.uid) ?? null;
  }, [model, dialog]);

  const openCreate = (dateIso: string, allDay: boolean, endDateIso?: string) => {
    setForm(draftForCreate(dateIso, allDay, endDateIso));
    setDialog({ mode: "create" });
  };

  const switchView = (next: CalendarViewId) => {
    setView(next);
    apiRef.current?.changeView(next);
  };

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

  const onDateClick = (arg: DateClickArg) => openCreate(arg.dateStr, arg.allDay);
  const onSelectRange = (arg: DateSelectArg) =>
    openCreate(arg.startStr, arg.allDay, arg.endStr);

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
      {hasConflict && (
        <DocumentConflictBanner
          onKeepMine={resolveConflictKeepMine}
          onReload={resolveConflictReload}
        />
      )}
      <EventCalendarHeader
        periodTitle={periodTitle}
        view={view}
        query={query}
        searchOpen={searchOpen}
        hideDone={hideDone}
        searchRef={searchRef}
        onPrev={() => apiRef.current?.prev()}
        onToday={() => apiRef.current?.today()}
        onNext={() => apiRef.current?.next()}
        onSwitchView={switchView}
        onQueryChange={setQuery}
        onSearchOpenChange={setSearchOpen}
        onEscapeSearch={() => {
          setQuery("");
          setSearchOpen(false);
          leafEl?.focus();
        }}
        onToggleHideDone={() => setHideDone((v) => !v)}
        onNewEvent={() =>
          openCreate(
            formatLocalDateTime(apiRef.current?.view.currentStart ?? new Date()),
            false,
          )
        }
      />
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
