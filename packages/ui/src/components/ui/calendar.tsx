import {
  Calendar as CalendarPrimitive,
  CalendarDay as CalendarDayPrimitive,
  CalendarGrid as CalendarGridPrimitive,
  CalendarHeading as CalendarHeadingPrimitive,
  CalendarNext as CalendarNextPrimitive,
  CalendarPrevious as CalendarPreviousPrimitive,
  CalendarWeekday as CalendarWeekdayPrimitive,
  createCalendarController,
  type CalendarController,
  type CalendarDayState as CalendarDayPrimitiveState,
  type CalendarMonthChangeReason,
  type CalendarValueChangeReason,
} from "@ui-sdk/react/calendar";
import { Icon } from "@workspace/ui/components/icons";
import { cn } from "@workspace/ui/lib/utils";
import type * as React from "react";
import type { ChangeDetails } from "./popup-placement";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";

export type {
  CalendarMonthChangeReason,
  CalendarValueChangeReason,
};

export type CalendarMode = "single" | "multiple" | "range";

/** ISO date selection: one date, several dates, a `[start, end]` range, or `null`. */
export type CalendarValue = string | string[] | [string, string] | null;

export type CalendarUnavailable =
  | string
  | { from: string; to: string }
  | { weekday: readonly number[] }
  | { before: string }
  | { after: string }
  | ((date: string) => boolean);

export interface CalendarDayInfo {
  /** ISO date, like `"2026-12-03"`. */
  date: string;
  /** Day of the month, like `"16"`. */
  label: string;
  selected: boolean;
  today: boolean;
  outside: boolean;
  disabled: boolean;
  unavailable: boolean;
  rangeStart: boolean;
  rangeEnd: boolean;
  inRange: boolean;
}

export interface CalendarClassNames {
  root?: string;
  nav?: string;
  heading?: string;
  previous?: string;
  next?: string;
  grid?: string;
  weekday?: string;
  day?: string;
  weekNumber?: string;
  weekNumberHeader?: string;
}

const DAY_CLASS_NAME = cn(
  "relative isolate h-(--cell-size) rounded-[var(--cell-radius)] align-middle text-center select-none sat-type-body font-normal text-[var(--sat-text-primary)] transition-colors",
  "hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
  "focus-visible:ring-[3px] focus-visible:ring-[var(--sat-control-focus-ring)]/50 focus-visible:outline-none",
  "data-[today]:font-medium data-[today]:ring-1 data-[today]:ring-[var(--sat-accent-primary)] data-[today]:ring-inset",
  "data-[outside]:text-[var(--sat-text-muted)] data-[outside]:opacity-50",
  "data-[unavailable]:text-[var(--sat-text-muted)]",
  "data-[disabled]:opacity-30",
  "data-[selected]:bg-[var(--sat-accent-primary)] data-[selected]:text-[var(--sat-text-inverse)] data-[selected]:hover:bg-[var(--sat-accent-primary)]",
  "data-[selected]:data-[range-middle]:rounded-none data-[selected]:data-[range-middle]:bg-[var(--sat-surface-3)] data-[selected]:data-[range-middle]:text-[var(--sat-text-primary)]",
  "data-[range-start]:data-[preview]:bg-[var(--sat-accent-primary)] data-[range-start]:data-[preview]:text-[var(--sat-text-inverse)]",
  "data-[range-end]:data-[preview]:bg-[var(--sat-accent-primary)] data-[range-end]:data-[preview]:text-[var(--sat-text-inverse)]",
  "data-[preview]:bg-[var(--sat-surface-3)] data-[preview]:text-[var(--sat-text-primary)]",
  "data-[range-start]:bg-[var(--sat-accent-primary)] data-[range-start]:text-[var(--sat-text-inverse)] data-[range-end]:bg-[var(--sat-accent-primary)] data-[range-end]:text-[var(--sat-text-inverse)]",
);

function toDayInfo(state: CalendarDayPrimitiveState): CalendarDayInfo {
  return {
    date: state.date,
    label: state.label,
    selected: state.selected,
    today: state.today,
    outside: state.outside,
    disabled: state.disabled,
    unavailable: state.unavailable,
    rangeStart: state.rangeStart,
    rangeEnd: state.rangeEnd,
    inRange: state.inRange,
  };
}

export interface CalendarDayButtonProps
  extends Omit<React.TdHTMLAttributes<HTMLTableCellElement>, "value" | "children"> {
  /** ISO date, like `"2026-12-03"`. */
  value: string;
  children?:
    | React.ReactNode
    | ((day: CalendarDayInfo) => React.ReactNode);
}

/** One day cell, on the UI SDK day part. Must render inside `Calendar`. */
function CalendarDayButton({
  value,
  className,
  children,
  ...props
}: CalendarDayButtonProps) {
  return (
    <CalendarDayPrimitive
      value={value}
      className={cn(DAY_CLASS_NAME, className)}
      {...props}
    >
      {(state) => {
        const day = toDayInfo(state);
        if (typeof children === "function") return children(day);
        return (
          children ?? (
            <span className="flex flex-col items-center justify-center">
              {day.label}
            </span>
          )
        );
      }}
    </CalendarDayPrimitive>
  );
}

function isoWeek(date: string): number {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + 3 - ((day.getUTCDay() + 6) % 7));
  const firstThursday = new Date(Date.UTC(day.getUTCFullYear(), 0, 4));
  const days = (day.getTime() - firstThursday.getTime()) / 86400000;
  return 1 + Math.round((days - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
}

export interface CalendarProps
  extends Omit<
    React.HTMLAttributes<HTMLDivElement>,
    "defaultValue" | "onChange"
  > {
  mode?: CalendarMode;
  value?: CalendarValue;
  defaultValue?: CalendarValue;
  onValueChange?: (
    value: CalendarValue,
    details: ChangeDetails<CalendarValueChangeReason>,
  ) => void;
  controller?: CalendarController;
  /** First month shown, like `"2026-12"`. */
  month?: string;
  defaultMonth?: string;
  onMonthChange?: (
    month: string,
    details: ChangeDetails<CalendarMonthChangeReason>,
  ) => void;
  min?: string;
  max?: string;
  unavailable?: CalendarUnavailable | readonly CalendarUnavailable[];
  disabled?: boolean;
  readOnly?: boolean;
  deselectable?: boolean;
  minDays?: number;
  maxDays?: number;
  allowUnavailable?: boolean;
  locale?: string;
  weekStartsOn?: number;
  weekdayFormat?: "narrow" | "short" | "long" | "two-letter";
  monthFormat?: "narrow" | "short" | "long";
  fixedWeeks?: boolean;
  showOutsideDays?: boolean;
  /** Today's ISO date. Defaults to the browser's today. */
  today?: string;
  classNames?: CalendarClassNames;
  /** Extra content under the day number, per day. */
  renderDayContent?: (day: CalendarDayInfo) => React.ReactNode;
  /** Inline style applied to every day cell. */
  dayStyle?: React.CSSProperties;
  onDayMouseDown?: React.MouseEventHandler<HTMLTableCellElement>;
  showWeekNumbers?: boolean;
  /** Fired by a week-number cell with that week's first ISO date. */
  onWeekSelect?: (weekStart: string, weekNumber: number) => void;
}

function Calendar({
  className,
  mode,
  value,
  defaultValue,
  onValueChange,
  controller,
  month,
  defaultMonth,
  onMonthChange,
  min,
  max,
  unavailable,
  disabled,
  readOnly,
  deselectable,
  minDays,
  maxDays,
  allowUnavailable,
  locale,
  weekStartsOn,
  weekdayFormat,
  monthFormat,
  fixedWeeks,
  showOutsideDays,
  today,
  classNames,
  renderDayContent,
  dayStyle,
  onDayMouseDown,
  showWeekNumbers,
  onWeekSelect,
  ...props
}: CalendarProps) {
  return (
    <CalendarPrimitive
      data-slot="calendar"
      mode={mode}
      value={value}
      defaultValue={defaultValue}
      onValueChange={
        onValueChange
          ? (next, details) => onValueChange(next, details)
          : undefined
      }
      controller={controller}
      month={month}
      defaultMonth={defaultMonth}
      onMonthChange={
        onMonthChange
          ? (next, details) => onMonthChange(next, details)
          : undefined
      }
      min={min}
      max={max}
      unavailable={unavailable}
      disabled={disabled}
      readOnly={readOnly}
      deselectable={deselectable}
      minDays={minDays}
      maxDays={maxDays}
      allowUnavailable={allowUnavailable}
      locale={locale}
      weekStartsOn={weekStartsOn}
      weekdayFormat={weekdayFormat}
      monthFormat={monthFormat}
      fixedWeeks={fixedWeeks}
      showOutsideDays={showOutsideDays}
      today={today}
      className={cn(
        "group/calendar w-fit p-2 [--cell-radius:var(--sat-radius-md)] [--cell-size:2rem]",
        classNames?.root,
        className,
      )}
      {...props}
    >
      <div
        className={cn(
          "relative flex items-center justify-between gap-1",
          classNames?.nav,
        )}
      >
        <CalendarPreviousPrimitive
          className={cn(
            "grid size-(--cell-size) shrink-0 place-items-center rounded-[var(--cell-radius)] text-[var(--sat-text-secondary)] transition-colors select-none hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] focus-visible:ring-[3px] focus-visible:ring-[var(--sat-control-focus-ring)]/50 focus-visible:outline-none data-[disabled]:opacity-50",
            classNames?.previous,
          )}
        >
          <Icon name="chevron-left" className="size-4" />
        </CalendarPreviousPrimitive>
        <CalendarHeadingPrimitive
          className={cn(
            "flex-1 text-center sat-type-body font-medium text-[var(--sat-text-primary)] select-none",
            classNames?.heading,
          )}
        />
        <CalendarNextPrimitive
          className={cn(
            "grid size-(--cell-size) shrink-0 place-items-center rounded-[var(--cell-radius)] text-[var(--sat-text-secondary)] transition-colors select-none hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] focus-visible:ring-[3px] focus-visible:ring-[var(--sat-control-focus-ring)]/50 focus-visible:outline-none data-[disabled]:opacity-50",
            classNames?.next,
          )}
        >
          <Icon name="chevron-right" className="size-4" />
        </CalendarNextPrimitive>
      </div>
      <CalendarGridPrimitive
        className={cn(
          "w-full table-fixed border-separate border-spacing-0",
          classNames?.grid,
        )}
      >
        {(grid) => (
          <>
            <thead>
              <tr>
                {showWeekNumbers && (
                  <th
                    className={cn(
                      "flex h-(--cell-size) items-center justify-center text-center sat-type-micro font-semibold text-[var(--sat-text-muted)] select-none",
                      classNames?.weekNumberHeader,
                    )}
                  >
                    Wk
                  </th>
                )}
                {grid.weekdays.map((weekday, index) => (
                  <CalendarWeekdayPrimitive
                    key={weekday}
                    index={index}
                    className={cn(
                      "sat-type-body font-normal text-[var(--sat-text-muted)] select-none",
                      classNames?.weekday,
                    )}
                  />
                ))}
              </tr>
            </thead>
            <tbody>
              {grid.weeks.map((week) => {
                const first = week[0];
                if (!first) return null;
                const weekNumber = isoWeek(first.date);
                return (
                  <tr key={first.date}>
                    {showWeekNumbers && (
                      <th
                        scope="row"
                        className={cn(
                          "p-0 text-center sat-type-micro text-[var(--sat-text-muted)]",
                          classNames?.weekNumber,
                        )}
                      >
                        {onWeekSelect ? (
                          <Tooltip>
                            <TooltipTrigger
                              render={
                                <button
                                  type="button"
                                  aria-label={`Open weekly note (W${weekNumber})`}
                                  onClick={() =>
                                    onWeekSelect(first.date, weekNumber)
                                  }
                                  className="flex h-(--cell-size) w-full items-center justify-center sat-type-micro text-[var(--sat-text-muted)] opacity-60 transition-opacity hover:text-[var(--sat-text-primary)] hover:opacity-100 focus-visible:ring-[3px] focus-visible:ring-[var(--sat-control-focus-ring)]/50 focus-visible:outline-none"
                                >
                                  W{weekNumber}
                                </button>
                              }
                            />
                            <TooltipContent>
                              {`Open weekly note (W${weekNumber})`}
                            </TooltipContent>
                          </Tooltip>
                        ) : (
                          `W${weekNumber}`
                        )}
                      </th>
                    )}
                    {week.map((cell) =>
                      cell.hidden ? (
                        <td key={cell.date} aria-hidden="true" />
                      ) : (
                        <CalendarDayButton
                          key={cell.date}
                          value={cell.date}
                          style={dayStyle}
                          onMouseDown={onDayMouseDown}
                          className={classNames?.day}
                        >
                          {(day) => (
                            <span className="flex flex-col items-center justify-center">
                              <span>{day.label}</span>
                              {renderDayContent?.(day)}
                            </span>
                          )}
                        </CalendarDayButton>
                      ),
                    )}
                  </tr>
                );
              })}
            </tbody>
          </>
        )}
      </CalendarGridPrimitive>
    </CalendarPrimitive>
  );
}

export { Calendar, CalendarDayButton, createCalendarController };
