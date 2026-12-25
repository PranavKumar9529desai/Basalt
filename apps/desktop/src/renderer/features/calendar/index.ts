// Native UI entry for the calendar feature (no React).
export { resolveWeekStart } from "./lib/resolveWeekStart";
export type { DayActivity } from "./types";
export type { WeekStartsOn } from "./lib/resolveWeekStart";
export {
  createEventCalendarView,
  type CreateEventCalendarViewOptions,
} from "./components/eventCalendarNative";
export {
  createDailyCalendarBasaltView,
  type DailyCalendarViewOptions,
} from "./components/dailyCalendarNative";
export { parseCalendarPreview } from "./lib/parse-preview";
