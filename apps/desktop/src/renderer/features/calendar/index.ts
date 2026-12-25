// Lazy UI entry for the calendar feature.

// TEMPORARY (until T14): pre-existing compatibility exports. Runtime API lives
// only in `./runtime`.
import { lazy } from "react";

export const CalendarView = lazy(() =>
  import("./components/CalendarView").then((m) => ({
    default: m.CalendarView,
  })),
);
export { resolveWeekStart } from "./lib/resolveWeekStart";

export type { DayActivity } from "./types";
