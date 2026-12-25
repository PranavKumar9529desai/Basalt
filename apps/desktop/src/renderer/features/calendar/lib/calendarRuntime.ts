import {
  draftForCreate,
  draftFromEvent,
  formatDraftDateInput,
  isDone,
  moveOrResizeEvent,
  normalizePriorityBucket,
  setDraftAllDay,
  toFullCalendarEvents,
  toggleEventDone,
  updateEventFromDraft,
  visibleEvents,
  createEventFromDraft,
  deleteEvent,
  type EventDraft,
} from "./engine";
import { cleanCalendarHit, eventFocusFields } from "./event-match";
import { buildMonthGrid, dayKey, monthGridForIso } from "./month-grid";
import { resolveWeekStart, type WeekStartsOn } from "./resolveWeekStart";
import type { CalendarEvent, CalendarModel } from "../types";

export interface CalendarRuntimeOptions {
  model?: CalendarModel;
  query?: string;
  hideDone?: boolean;
  parsePreviewPort?: CalendarParsePreviewPort;
}

export interface CalendarParsePreviewPort {
  parsePreview(content: string): Promise<CalendarModel>;
}

export interface CalendarRuntimeSnapshot {
  readonly query: string;
  readonly hideDone: boolean;
  readonly eventCount: number;
  readonly visibleCount: number;
}

export function emptyCalendarModel(): CalendarModel {
  return {
    frontmatter: null,
    events: [],
    shell_lines: [],
    prefix: "",
    suffix: "",
  };
}

/**
 * Vault-scoped pure calendar controller: model mutations, filtering,
 * FullCalendar projection, drafts, month grid, event matching, and week-start
 * resolution. FullCalendar UI, React hooks, and endpoint persistence stay
 * behind the lazy `index.ts` entry.
 */
export class CalendarRuntimeController {
  private model: CalendarModel;
  private query: string;
  private hideDone: boolean;
  private readonly parsePreviewPort: CalendarParsePreviewPort | undefined;
  private disposed = false;

  constructor(options: CalendarRuntimeOptions = {}) {
    this.model = options.model ?? emptyCalendarModel();
    this.query = options.query ?? "";
    this.hideDone = options.hideDone ?? false;
    this.parsePreviewPort = options.parsePreviewPort;
  }

  private get active(): boolean {
    return !this.disposed;
  }

  getModel(): CalendarModel {
    return this.model;
  }

  setModel(model: CalendarModel): void {
    if (!this.active) return;
    this.model = model;
  }

  getQuery(): string {
    return this.query;
  }

  setQuery(query: string): void {
    if (!this.active) return;
    this.query = query;
  }

  getHideDone(): boolean {
    return this.hideDone;
  }

  setHideDone(hideDone: boolean): void {
    if (!this.active) return;
    this.hideDone = hideDone;
  }

  getSnapshot(): CalendarRuntimeSnapshot {
    return {
      query: this.query,
      hideDone: this.hideDone,
      eventCount: this.model.events.length,
      visibleCount: visibleEvents(this.model, this.query, this.hideDone).length,
    };
  }

  visibleEvents(): CalendarEvent[] {
    return visibleEvents(this.model, this.query, this.hideDone);
  }

  toFullCalendarEvents() {
    return toFullCalendarEvents(this.model, this.query, this.hideDone);
  }

  createEvent(draft: EventDraft): CalendarModel {
    if (!this.active) return this.model;
    this.model = createEventFromDraft(this.model, draft);
    return this.model;
  }

  updateEvent(uid: string, draft: EventDraft): CalendarModel {
    if (!this.active) return this.model;
    this.model = updateEventFromDraft(this.model, uid, draft);
    return this.model;
  }

  moveOrResizeEvent(
    uid: string,
    start: Date,
    end: Date | null,
    allDay: boolean,
  ): CalendarModel {
    if (!this.active) return this.model;
    this.model = moveOrResizeEvent(this.model, uid, start, end, allDay);
    return this.model;
  }

  toggleEventDone(uid: string): CalendarModel {
    if (!this.active) return this.model;
    this.model = toggleEventDone(this.model, uid);
    return this.model;
  }

  deleteEvent(uid: string): CalendarModel {
    if (!this.active) return this.model;
    this.model = deleteEvent(this.model, uid);
    return this.model;
  }

  normalizePriorityBucket(priority: number | undefined): number | undefined {
    return normalizePriorityBucket(priority);
  }

  formatDraftDateInput(
    draft: EventDraft,
    which: "date" | "endDate",
  ): string {
    return formatDraftDateInput(draft, which);
  }

  setDraftAllDay(draft: EventDraft, allDay: boolean): EventDraft {
    return setDraftAllDay(draft, allDay);
  }

  draftForCreate(
    dateIso: string,
    allDay: boolean,
    endDateIso?: string,
  ): EventDraft {
    return draftForCreate(dateIso, allDay, endDateIso);
  }

  draftFromEvent(event: CalendarEvent): EventDraft {
    return draftFromEvent(event);
  }

  isDone(event: Pick<CalendarEvent, "status">): boolean {
    return isDone(event);
  }

  cleanCalendarHit(line: string | null | undefined): string {
    return cleanCalendarHit(line);
  }

  eventFocusFields(event: CalendarEvent): string[] {
    return eventFocusFields(event);
  }

  buildMonthGrid(year: number, month: number) {
    return buildMonthGrid(year, month);
  }

  monthGridForIso(iso: string | null | undefined) {
    return monthGridForIso(iso);
  }

  dayKey(iso: string): string {
    return dayKey(iso);
  }

  resolveWeekStart(setting: string, localeCode: string): WeekStartsOn {
    return resolveWeekStart(setting, localeCode);
  }

  async parsePreview(content: string): Promise<CalendarModel | undefined> {
    if (!this.active || !this.parsePreviewPort) return undefined;
    const model = await this.parsePreviewPort.parsePreview(content);
    if (!this.active) return undefined;
    this.model = model;
    return model;
  }

  reset(): void {
    if (!this.active) return;
    this.model = emptyCalendarModel();
    this.query = "";
    this.hideDone = false;
  }

  dispose(): void {
    if (!this.active) return;
    this.disposed = true;
    this.model = emptyCalendarModel();
    this.query = "";
    this.hideDone = false;
  }
}

export function createCalendarRuntimeController(
  options?: CalendarRuntimeOptions,
): CalendarRuntimeController {
  return new CalendarRuntimeController(options);
}
