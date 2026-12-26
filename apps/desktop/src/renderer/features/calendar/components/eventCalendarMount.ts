/**
 * Imperative `@fullcalendar/core` leaf mount using pure Vanilla TS + signals
 * (ADR-0151). Shared by the native `BasaltView` factory and the temporary
 * legacy React wrapper. Zero React or `@fullcalendar/react` imports.
 */

import { Calendar, type DateSelectArg, type EventClickArg, type EventDropArg } from "@fullcalendar/core";
import dayGridPlugin from "@fullcalendar/daygrid";
import interactionPlugin, { type DateClickArg, type EventResizeDoneArg } from "@fullcalendar/interaction";
import listPlugin from "@fullcalendar/list";
import timeGridPlugin from "@fullcalendar/timegrid";
import { mountVanillaButton, type VanillaButtonOptions, type VanillaControl } from "@workspace/ui/components/ui/vanilla-primitive";
import { batch, computed, DisposableStore, effect, isEditableTarget, signal } from "@workspace/utils/pure";
import {
  createEventFromDraft, deleteEvent, draftForCreate, draftFromEvent, EMPTY_DRAFT,
  formatLocalDateTime, moveOrResizeEvent, toFullCalendarEvents, toggleEventDone,
  updateEventFromDraft, type EventDraft,
} from "../lib/engine";
import type { CalendarModel } from "../types";
import { mountEventCalendarHeader, VIEW_TABS, type CalendarViewId } from "./eventCalendarHeader";
import { mountEventFormDialog, type EventDialogTarget } from "./eventFormDialog";
import "./EventCalendarView.css";

const VIEW_BY_KEY: Record<string, CalendarViewId> = Object.freeze({
  m: "dayGridMonth", w: "timeGridWeek", d: "timeGridDay", a: "listWeek",
});

export interface CalendarLeafViewState {
  readonly view: CalendarViewId;
  readonly activeDate: string;
}

export interface CalendarDocumentSnapshot {
  readonly model: CalendarModel | null;
  readonly isLoaded: boolean;
  readonly hasConflict: boolean;
}

export interface CalendarDocumentPort {
  applyMutation(updater: (model: CalendarModel) => CalendarModel): void;
  resolveConflictKeepMine(): void;
  resolveConflictReload(): void;
  openNote?: (path: string) => Promise<string | null>;
}

export interface MountEventCalendarOptions {
  readonly initial?: CalendarDocumentSnapshot;
  readonly initialView?: CalendarViewId;
  readonly initialDate?: string;
  readonly dialogContainer?: HTMLElement;
  readonly port: CalendarDocumentPort;
}

export interface EventCalendarHandle {
  readonly element: HTMLDivElement;
  updateDocument(snapshot: CalendarDocumentSnapshot): void;
  resetTransientState(): void;
  getViewState(): CalendarLeafViewState;
  onShow(): void;
  onHide(): void;
  focus(): void;
  destroy(): void;
}

function defaultPeriodTitle(): string {
  return new Intl.DateTimeFormat(undefined, {
    month: "long",
    year: "numeric",
  }).format(new Date());
}

export function normalizeViewId(value: unknown): CalendarViewId {
  if (typeof value === "string" && VIEW_TABS.some((tab) => tab.id === value)) {
    return value as CalendarViewId;
  }
  return "dayGridMonth";
}

function createConflictBanner(
  onKeepMine: () => void,
  onReload: () => void,
): { readonly element: HTMLDivElement; destroy(): void } {
  const banner = document.createElement("div");
  banner.className = "event-calendar-conflict";
  banner.setAttribute("role", "alert");

  const text = document.createElement("span");
  text.className = "event-calendar-conflict-text sat-type-compact";
  text.textContent =
    "File changed externally. Keep your edits or reload from disk?";

  const keepBtn: VanillaControl<VanillaButtonOptions> = mountVanillaButton({
    type: "button",
    className:
      "event-calendar-btn event-calendar-btn-xs event-calendar-conflict-keep",
    onClick: () => onKeepMine(),
  });
  keepBtn.element.textContent = "Keep mine";

  const reloadBtn: VanillaControl<VanillaButtonOptions> = mountVanillaButton({
    type: "button",
    className:
      "event-calendar-btn event-calendar-btn-xs event-calendar-btn-outline",
    onClick: () => onReload(),
  });
  reloadBtn.element.textContent = "Reload";

  banner.append(text, keepBtn.element, reloadBtn.element);

  return {
    element: banner,
    destroy() {
      keepBtn.destroy();
      reloadBtn.destroy();
      banner.remove();
    },
  };
}

/**
 * Mount the native `@fullcalendar/core` calendar leaf into `containerEl`.
 */
export function mountEventCalendar(
  containerEl: HTMLElement,
  options: MountEventCalendarOptions,
): EventCalendarHandle {
  const disposables = new DisposableStore();
  const port = options.port;
  let destroyed = false;
  let calendar: Calendar | null = null;
  let calendarInitializedWithEvents = false;

  const docModel = signal<CalendarModel | null>(options.initial?.model ?? null);
  const isLoaded = signal<boolean>(options.initial?.isLoaded ?? false);
  const hasConflict = signal<boolean>(options.initial?.hasConflict ?? false);
  const view = signal<CalendarViewId>(options.initialView ?? "dayGridMonth");
  const dialog = signal<EventDialogTarget>(null);
  const form = signal<EventDraft>(EMPTY_DRAFT);
  const query = signal<string>("");
  const searchOpen = signal<boolean>(false);
  const hideDone = signal<boolean>(false);
  const periodTitle = signal<string>(defaultPeriodTitle());
  let activeDateIso = options.initialDate ?? formatLocalDateTime(new Date());

  const fcEvents = computed(() => {
    const m = docModel.get();
    return m ? toFullCalendarEvents(m, query.get(), hideDone.get()) : [];
  });

  const editingEvent = computed(() => {
    const m = docModel.get();
    const target = dialog.get();
    if (!m || target?.mode !== "edit") return null;
    return m.events.find((e) => e.uid === target.uid) ?? null;
  });

  const leafEl = document.createElement("div");
  leafEl.className = "event-calendar-leaf sat-type-body";
  leafEl.tabIndex = -1;
  leafEl.setAttribute("data-basalt-calendar-leaf", "");

  const loadingEl = document.createElement("div");
  loadingEl.className = "event-calendar-empty sat-type-label";
  loadingEl.textContent = "Loading calendar…";

  const errorEl = document.createElement("div");
  errorEl.className = "event-calendar-empty sat-type-label";
  errorEl.textContent = "Couldn't load this calendar.";

  const conflictBanner = createConflictBanner(
    () => port.resolveConflictKeepMine(),
    () => port.resolveConflictReload(),
  );

  const openCreate = (dateIso: string, allDay: boolean, endDateIso?: string) => {
    batch(() => {
      form.set(draftForCreate(dateIso, allDay, endDateIso));
      dialog.set({ mode: "create" });
    });
  };

  const switchView = (next: CalendarViewId) => {
    view.set(next);
    if (calendar && calendar.view.type !== next) {
      calendar.changeView(next);
    }
  };

  const header = mountEventCalendarHeader(
    {
      periodTitle: periodTitle.get(),
      view: view.get(),
      query: query.get(),
      searchOpen: searchOpen.get(),
      hideDone: hideDone.get(),
    },
    {
      onPrev: () => calendar?.prev(),
      onToday: () => calendar?.today(),
      onNext: () => calendar?.next(),
      onSwitchView: switchView,
      onQueryChange: (next) => query.set(next),
      onSearchOpenChange: (open) => {
        searchOpen.set(open);
        if (open) header.focusSearch();
      },
      onEscapeSearch: () => {
        batch(() => {
          query.set("");
          searchOpen.set(false);
        });
        leafEl.focus();
      },
      onToggleHideDone: () => hideDone.set(!hideDone.get()),
      onNewEvent: () =>
        openCreate(
          formatLocalDateTime(calendar?.view.currentStart ?? new Date()),
          false,
        ),
    },
  );

  const gridEl = document.createElement("div");
  gridEl.className = "event-calendar-grid";
  const calendarHostEl = document.createElement("div");
  calendarHostEl.className = "event-calendar-fc-host";
  gridEl.appendChild(calendarHostEl);

  const formDialog = mountEventFormDialog(
    {
      dialog: dialog.get(),
      editingEvent: editingEvent.get(),
      form: form.get(),
    },
    {
      setForm: (updater) => form.set(updater(form.get())),
      onSubmit: () => {
        const target = dialog.get();
        const draft = form.get();
        if (!target || draft.title.trim().length === 0) return;
        if (target.mode === "edit") {
          const uid = target.uid;
          port.applyMutation((m) => updateEventFromDraft(m, uid, draft));
        } else {
          port.applyMutation((m) => createEventFromDraft(m, draft));
        }
        dialog.set(null);
      },
      onDelete: () => {
        const target = dialog.get();
        if (target?.mode !== "edit") return;
        const uid = target.uid;
        port.applyMutation((m) => deleteEvent(m, uid));
        dialog.set(null);
      },
      onToggleDone: () => {
        const target = dialog.get();
        if (target?.mode !== "edit") return;
        const uid = target.uid;
        port.applyMutation((m) => toggleEventDone(m, uid));
      },
      onOpenLinkedNote: port.openNote
        ? (path) => {
            dialog.set(null);
            void port.openNote?.(path);
          }
        : undefined,
      onClose: () => dialog.set(null),
    },
    options.dialogContainer,
  );

  const destroyCalendar = () => {
    if (!calendar) return;
    calendar.destroy();
    calendar = null;
    calendarInitializedWithEvents = false;
  };

  const ensureCalendarMounted = () => {
    if (calendar || destroyed) return;
    calendarInitializedWithEvents = true;
    calendar = new Calendar(calendarHostEl, {
      plugins: [dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin],
      initialView: view.get(),
      initialDate: options.initialDate,
      headerToolbar: false,
      datesSet: (arg) => {
        const nextView = normalizeViewId(arg.view.type);
        activeDateIso = formatLocalDateTime(arg.view.currentStart);
        batch(() => {
          periodTitle.set(arg.view.title);
          if (view.get() !== nextView) view.set(nextView);
        });
      },
      height: "100%",
      events: fcEvents.get(),
      editable: true,
      selectable: true,
      nowIndicator: true,
      weekNumbers: true,
      dayMaxEvents: 3,
      dateClick: (arg: DateClickArg) => openCreate(arg.dateStr, arg.allDay),
      select: (arg: DateSelectArg) =>
        openCreate(arg.startStr, arg.allDay, arg.endStr),
      eventClick: (arg: EventClickArg) => {
        const m = docModel.get();
        if (!m) return;
        const found = m.events.find((e) => e.uid === arg.event.id);
        if (!found) return;
        batch(() => {
          form.set(draftFromEvent(found));
          dialog.set({ mode: "edit", uid: found.uid });
        });
      },
      eventDrop: (arg: EventDropArg) => {
        const { id, start, end, allDay } = arg.event;
        if (!start) return arg.revert();
        port.applyMutation((m) => moveOrResizeEvent(m, id, start, end, allDay));
      },
      eventResize: (arg: EventResizeDoneArg) => {
        const { id, start, end, allDay } = arg.event;
        if (!start) return arg.revert();
        port.applyMutation((m) => moveOrResizeEvent(m, id, start, end, allDay));
      },
    });
    calendar.render();
  };

  let surfaceMode: "loading" | "error" | "ready" | null = null;
  let lastConflictShown = false;

  const syncSurface = (
    loaded: boolean,
    model: CalendarModel | null,
    conflict: boolean,
  ) => {
    const nextMode = !loaded ? "loading" : !model ? "error" : "ready";
    if (nextMode === "ready") {
      if (surfaceMode !== "ready" || conflict !== lastConflictShown) {
        surfaceMode = "ready";
        lastConflictShown = conflict;
        const children: HTMLElement[] = [];
        if (conflict) children.push(conflictBanner.element);
        children.push(header.element, gridEl);
        leafEl.replaceChildren(...children);
      }
      ensureCalendarMounted();
    } else if (nextMode !== surfaceMode) {
      surfaceMode = nextMode;
      lastConflictShown = false;
      destroyCalendar();
      leafEl.replaceChildren(nextMode === "loading" ? loadingEl : errorEl);
    }
  };

  disposables.addEventListener(leafEl, "keydown", (event) => {
    const ev = event as KeyboardEvent;
    if (dialog.get() !== null) return;
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (isEditableTarget(ev.target)) return;

    const nextView = VIEW_BY_KEY[ev.key];
    if (nextView) {
      switchView(nextView);
      ev.preventDefault();
      return;
    }

    switch (ev.key) {
      case "t":
        calendar?.today();
        break;
      case "ArrowLeft":
        calendar?.prev();
        break;
      case "ArrowRight":
        calendar?.next();
        break;
      case "n":
        openCreate(
          formatLocalDateTime(calendar?.view.currentStart ?? new Date()),
          false,
        );
        break;
      case "/":
        searchOpen.set(true);
        header.focusSearch();
        break;
      case "h":
        hideDone.set(!hideDone.get());
        break;
      default:
        return;
    }
    ev.preventDefault();
  });

  const addEffect = (fn: () => void) => {
    const eff = effect(fn);
    disposables.add(() => eff.dispose());
  };

  addEffect(() => {
    syncSurface(isLoaded.get(), docModel.get(), hasConflict.get());
  });
  addEffect(() => {
    const nextEvents = fcEvents.get();
    if (!calendar) return;
    if (calendarInitializedWithEvents) {
      calendarInitializedWithEvents = false;
      return;
    }
    calendar.batchRendering(() => {
      calendar?.setOption("events", nextEvents);
    });
  });
  addEffect(() => {
    header.update({
      periodTitle: periodTitle.get(),
      view: view.get(),
      query: query.get(),
      searchOpen: searchOpen.get(),
      hideDone: hideDone.get(),
    });
  });
  addEffect(() => {
    formDialog.update(
      {
        dialog: dialog.get(),
        editingEvent: editingEvent.get(),
        form: form.get(),
      },
      {
        onOpenLinkedNote: port.openNote
          ? (path) => {
              dialog.set(null);
              void port.openNote?.(path);
            }
          : undefined,
      },
    );
  });

  containerEl.replaceChildren(leafEl);

  return {
    element: leafEl,
    updateDocument(snapshot: CalendarDocumentSnapshot): void {
      if (destroyed) return;
      batch(() => {
        docModel.set(snapshot.model);
        isLoaded.set(snapshot.isLoaded);
        hasConflict.set(snapshot.hasConflict);
      });
    },
    resetTransientState(): void {
      if (destroyed) return;
      batch(() => {
        dialog.set(null);
        form.set(EMPTY_DRAFT);
        query.set("");
        searchOpen.set(false);
        hideDone.set(false);
      });
    },
    getViewState(): CalendarLeafViewState {
      return { view: view.get(), activeDate: activeDateIso };
    },
    onShow(): void {
      if (destroyed) return;
      leafEl.dataset.viewVisible = "true";
      calendar?.updateSize();
    },
    onHide(): void {
      if (destroyed) return;
      leafEl.dataset.viewVisible = "false";
    },
    focus(): void {
      leafEl.focus();
    },
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      disposables.dispose();
      destroyCalendar();
      formDialog.destroy();
      header.destroy();
      conflictBanner.destroy();
      leafEl.remove();
    },
  };
}
