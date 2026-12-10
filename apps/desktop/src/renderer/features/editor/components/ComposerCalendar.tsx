import {
  Calendar,
  type CalendarClassNames,
} from "@workspace/ui/components/ui/calendar";
import { HOVER_WASH } from "../lib/composerStyles";
import { formatIsoDate, parseIsoDate } from "../lib/composerOverlay";

const CALENDAR_CLASS_NAMES: CalendarClassNames = {
  root: "w-full",
  heading:
    "flex h-8 items-center justify-center px-8 sat-type-compact font-medium text-[var(--sat-text-primary)]",
  previous: [
    "flex size-7 items-center justify-center rounded-[var(--sat-radius-sm)] p-0",
    "text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]",
    HOVER_WASH,
  ].join(" "),
  next: [
    "flex size-7 items-center justify-center rounded-[var(--sat-radius-sm)] p-0",
    "text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]",
    HOVER_WASH,
  ].join(" "),
  grid: "w-full",
  weekday:
    "sat-type-micro font-normal uppercase text-[var(--sat-text-muted)]",
  day: [
    "text-[var(--sat-text-secondary)]",
    HOVER_WASH,
    "data-[today]:font-medium data-[today]:text-[var(--sat-accent-primary)]",
    "data-[selected]:bg-[var(--sat-accent-fill)] data-[selected]:font-medium data-[selected]:text-[var(--sat-text-on-accent)] data-[selected]:hover:bg-[var(--sat-accent-fill)] data-[selected]:hover:opacity-90",
    "data-[selected]:data-[today]:text-[var(--sat-text-on-accent)]",
  ].join(" "),
};

export function ComposerCalendar({
  month,
  onMonthChange,
  onDayClick,
}: {
  month: Date;
  onMonthChange: (month: Date) => void;
  onDayClick: (day: Date) => void;
}) {
  // The composer holds Dates; the calendar seam is ISO strings. Convert only
  // at this boundary (highlighted date = selected day and shown month).
  const selected = formatIsoDate(month);
  return (
    <Calendar
      mode="single"
      value={selected}
      month={selected.slice(0, 7)}
      onMonthChange={(next) =>
        onMonthChange(
          new Date(Number(next.slice(0, 4)), Number(next.slice(5, 7)) - 1, 1),
        )
      }
      onValueChange={(next) => {
        if (typeof next === "string" && next !== "") {
          onDayClick(parseIsoDate(next));
        }
      }}
      showOutsideDays={false}
      classNames={CALENDAR_CLASS_NAMES}
      dayStyle={{ fontSize: "var(--sat-type-compact)" }}
      // Keep focus in the editor; the overlay is modeless and a focused day
      // cell would both steal typing and paint the calendar's focus ring.
      onDayMouseDown={(event) => event.preventDefault()}
      className="px-1.5 pb-1 [--cell-radius:var(--sat-radius-sm)]"
    />
  );
}
