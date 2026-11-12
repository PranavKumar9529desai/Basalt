import type { ButtonHTMLAttributes, CSSProperties } from "react";
import { Button } from "@workspace/ui/components/ui/button";
import { Calendar } from "@workspace/ui/components/ui/calendar";
import { cn } from "@workspace/ui/lib/utils";
import { DAY_BUTTON, HOVER_WASH } from "../lib/composerStyles";

interface ComposerDayButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement> {
  modifiers: { selected?: boolean; today?: boolean };
}

function ComposerDayButton({
  modifiers,
  className,
  ...props
}: ComposerDayButtonProps) {
  return (
    <Button
      variant="ghost"
      size="icon"
      {...props}
      // Keep focus in the editor; the overlay is modeless and a focused day
      // button would both steal typing and paint the primitive's focus ring.
      onMouseDown={(event) => event.preventDefault()}
      // The primitive's Button base is body type; a calendar cell is compact.
      style={{ fontSize: "var(--sat-type-compact)" }}
      className={cn(
        DAY_BUTTON,
        modifiers.selected
          ? "bg-[var(--sat-accent-fill)] font-medium text-[var(--sat-text-on-accent)] hover:opacity-90"
          : cn("text-[var(--sat-text-secondary)]", HOVER_WASH),
        modifiers.today &&
          !modifiers.selected &&
          "font-medium text-[var(--sat-accent-primary)]",
        className,
      )}
    />
  );
}

const CALENDAR_CLASS_NAMES = {
  root: "w-full",
  months: "relative flex w-full flex-col",
  month: "w-full",
  month_caption: "flex h-8 w-full items-center justify-center px-8",
  caption_label:
    "sat-type-compact font-medium text-[var(--sat-text-primary)]",
  nav: "absolute inset-x-0 top-0 flex w-full items-center justify-between",
  button_previous: cn(
    "flex size-7 items-center justify-center rounded-[var(--sat-radius-sm)] p-0",
    "text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]",
    HOVER_WASH,
  ),
  button_next: cn(
    "flex size-7 items-center justify-center rounded-[var(--sat-radius-sm)] p-0",
    "text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]",
    HOVER_WASH,
  ),
  month_grid: "w-full border-collapse",
  weekdays: "mt-1 flex w-full",
  weekday:
    "flex-1 sat-type-micro font-normal uppercase text-[var(--sat-text-muted)]",
  week: "mt-0.5 flex w-full",
  day: "group/day relative p-0 text-center",
  today:
    "bg-transparent ring-0 text-[var(--sat-accent-primary)] data-[selected=true]:rounded-[var(--sat-radius-sm)]",
  outside: "invisible",
  disabled: "opacity-30",
} as const;

export function ComposerCalendar({
  month,
  onMonthChange,
  onDayClick,
}: {
  month: Date;
  onMonthChange: (month: Date) => void;
  onDayClick: (day: Date) => void;
}) {
  return (
    <Calendar
      mode="single"
      month={month}
      selected={month}
      onMonthChange={onMonthChange}
      onDayClick={onDayClick}
      showOutsideDays={false}
      classNames={CALENDAR_CLASS_NAMES}
      components={{ DayButton: ComposerDayButton }}
      style={{ "--cell-radius": "var(--sat-radius-sm)" } as CSSProperties}
      className="px-1.5 pb-1"
    />
  );
}
