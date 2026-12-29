/**
 * Boot-safe runtime entry (ADR-0150): pure calendar model/filter/grid
 * controller and activation. React views, FullCalendar, endpoint persistence,
 * and preview IPC stay behind the lazy `index.ts` entry.
 */
import {
  createCalendarRuntimeController,
  type CalendarRuntimeController,
  type CalendarRuntimeOptions,
  type CalendarRuntimeSnapshot,
} from "./lib/calendarRuntime";
import type { EventDraft } from "./lib/engine";
import type { CalendarEvent, CalendarModel } from "./types";
import type { EventInput } from "@fullcalendar/core";
import type { MonthGrid } from "./lib/month-grid";
import type { WeekStartsOn } from "./lib/resolveWeekStart";

export type {
  CalendarParsePreviewPort,
  CalendarRuntimeController,
  CalendarRuntimeOptions,
  CalendarRuntimeSnapshot,
} from "./lib/calendarRuntime";
export { resolveWeekStart as resolveCalendarWeekStart } from "./lib/resolveWeekStart";

export interface CalendarRuntimeActivation {
  readonly id: "calendar";
  readonly name: "calendar";
  readonly controller: CalendarRuntimeController;
  getModel(): CalendarModel;
  setModel(model: CalendarModel): void;
  getSnapshot(): CalendarRuntimeSnapshot;
  setQuery(query: string): void;
  setHideDone(hideDone: boolean): void;
  visibleEvents(): CalendarEvent[];
  toFullCalendarEvents(): EventInput[];
  createEvent(draft: EventDraft): CalendarModel;
  updateEvent(uid: string, draft: EventDraft): CalendarModel;
  toggleEventDone(uid: string): CalendarModel;
  deleteEvent(uid: string): CalendarModel;
  buildMonthGrid(year: number, month: number): MonthGrid;
  resolveWeekStart(setting: string, localeCode: string): WeekStartsOn;
  parsePreview(content: string): Promise<CalendarModel | undefined>;
  reset(): void;
  dispose(): void;
}

export interface CalendarRuntimeDescriptor {
  readonly id: "calendar";
  readonly name: "calendar";
  activate(options?: CalendarRuntimeOptions): CalendarRuntimeActivation;
}

export function activateCalendarRuntime(
  options?: CalendarRuntimeOptions,
): CalendarRuntimeActivation {
  const controller = createCalendarRuntimeController(options);
  return {
    id: "calendar",
    name: "calendar",
    controller,
    getModel: () => controller.getModel(),
    setModel: (model) => controller.setModel(model),
    getSnapshot: () => controller.getSnapshot(),
    setQuery: (query) => controller.setQuery(query),
    setHideDone: (hideDone) => controller.setHideDone(hideDone),
    visibleEvents: () => controller.visibleEvents(),
    toFullCalendarEvents: () => controller.toFullCalendarEvents(),
    createEvent: (draft) => controller.createEvent(draft),
    updateEvent: (uid, draft) => controller.updateEvent(uid, draft),
    toggleEventDone: (uid) => controller.toggleEventDone(uid),
    deleteEvent: (uid) => controller.deleteEvent(uid),
    buildMonthGrid: (year, month) => controller.buildMonthGrid(year, month),
    resolveWeekStart: (setting, localeCode) =>
      controller.resolveWeekStart(setting, localeCode),
    parsePreview: (content) => controller.parsePreview(content),
    reset: () => controller.reset(),
    dispose: () => controller.dispose(),
  };
}

export const calendarRuntimeDescriptor: CalendarRuntimeDescriptor = Object.freeze({
  id: "calendar",
  name: "calendar",
  activate: activateCalendarRuntime,
});
