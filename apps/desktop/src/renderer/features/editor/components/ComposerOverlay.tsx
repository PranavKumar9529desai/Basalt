/* eslint-disable jsx-a11y/prefer-tag-over-role -- ADR-099 requires a non-modal
   dialog/listbox anchored to a document position. Native <dialog> is modal and
   focus-trapping, and <select>/<datalist> cannot render a calendar or grid. */
import { useEffect, useMemo, useState } from "react";
import {
  IconArrowDown,
  IconArrowLeft,
  IconArrowRight,
  IconArrowUp,
  IconChevronDown,
  IconChevronUp,
  IconChevronsDown,
  IconChevronsUp,
  IconCornerDownLeft,
  IconMinus,
} from "@tabler/icons-react";
import type { ButtonHTMLAttributes, CSSProperties } from "react";
import { Calendar } from "@workspace/ui/components/ui/calendar";
import {
  Popover,
  PopoverContent,
} from "@workspace/ui/components/ui/popover";
import { cn } from "@workspace/ui/lib/utils";
import { useKeybindingScope } from "@workspace/keybindings";
import {
  chooseComposerStep,
  commitComposerStep,
  dismissComposerStep,
  formatIsoDate,
  getComposerStep,
  moveComposerStep,
  parseIsoDate,
  setComposerMonth,
  subscribeComposerStep,
} from "../lib/composerOverlay";

const OPTION_ICONS: Record<string, typeof IconMinus> = {
  "chevrons-up": IconChevronsUp,
  "chevron-up": IconChevronUp,
  minus: IconMinus,
  "chevron-down": IconChevronDown,
  "chevrons-down": IconChevronsDown,
};

// A wash over the popover surface, so hover reads the same in light and dark
// themes without inventing a fourth surface step.
const HOVER_WASH =
  "hover:bg-[color-mix(in_srgb,var(--sat-text-muted)_14%,transparent)]";
const KEYCAP =
  "flex h-[18px] min-w-[18px] items-center justify-center rounded-[var(--sat-radius-sm)] border border-[var(--sat-editor-popover-border)] px-1 sat-type-micro text-[var(--sat-editor-popover-muted)]";

const ROW_BASE =
  "flex h-7 min-w-0 flex-1 items-center gap-2 rounded-[var(--sat-radius-sm)] px-2 text-left sat-type-body transition-colors";
const ROW_SELECTED =
  "bg-[var(--sat-surface-3)] font-medium text-[var(--sat-editor-popover-text)]";
const ROW_IDLE =
  "text-[var(--sat-editor-popover-text)] hover:text-[var(--sat-text-primary)]";

const DAY_BUTTON =
  "relative flex size-(--cell-size) items-center justify-center rounded-[var(--sat-radius-sm)] sat-type-compact tabular-nums outline-hidden transition-colors";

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
    // eslint-disable-next-line basalt/no-raw-button-in-apps -- editor chrome: the calendar's DayButton contract is a native button
    <button
      type="button"
      {...props}
      // Keep focus in the editor; the overlay is modeless and a focused day
      // button would both steal typing and paint the primitive's focus ring.
      onMouseDown={(event) => event.preventDefault()}
      className={cn(
        DAY_BUTTON,
        modifiers.selected
          ? "bg-[var(--sat-accent-fill)] font-medium text-[var(--sat-text-on-accent)] hover:opacity-90"
          : cn("text-[var(--sat-text-secondary)]", HOVER_WASH, "hover:text-[var(--sat-text-primary)]"),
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
    "sat-type-compact font-medium text-[var(--sat-editor-popover-text)]",
  nav: "absolute inset-x-0 top-0 flex w-full items-center justify-between",
  button_previous: cn(
    "flex size-7 items-center justify-center rounded-[var(--sat-radius-sm)] p-0",
    "text-[var(--sat-editor-popover-muted)] hover:text-[var(--sat-editor-popover-text)]",
    HOVER_WASH,
  ),
  button_next: cn(
    "flex size-7 items-center justify-center rounded-[var(--sat-radius-sm)] p-0",
    "text-[var(--sat-editor-popover-muted)] hover:text-[var(--sat-editor-popover-text)]",
    HOVER_WASH,
  ),
  month_grid: "w-full border-collapse",
  weekdays: "mt-1 flex w-full",
  weekday:
    "flex-1 sat-type-micro font-normal uppercase text-[var(--sat-editor-popover-muted)]",
  week: "mt-0.5 flex w-full",
  day: "group/day relative p-0 text-center",
  today:
    "bg-transparent ring-0 text-[var(--sat-accent-primary)] data-[selected=true]:rounded-[var(--sat-radius-sm)]",
  outside: "invisible",
  disabled: "opacity-30",
} as const;

/**
 * The composer's structure surface (ADR-099 §1): calendar, priority and
 * recurrence steps, anchored at a document position and rendered at body level
 * so no CodeMirror list limit applies. Rendered once globally from
 * `Overlays.tsx`; the module store ensures one step at a time.
 *
 * Focus stays in the editor — the popover is non-modal and never takes focus,
 * so a user can keep typing the task description while it is open. Keys are
 * routed through an isolated keybinding scope, which also keeps the app's
 * global bindings from firing underneath it.
 */
export function ComposerOverlay() {
  const [, rerender] = useState(0);

  useEffect(() => {
    return subscribeComposerStep(() => rerender((count) => count + 1));
  }, []);

  const pending = getComposerStep();
  const surface = pending?.request.step.surface;
  const isCalendar = surface === "calendar";
  // `grid` is two columns: vertical keys jump a row, horizontal keys a cell.
  const columns = surface === "grid" ? 2 : 1;

  useKeybindingScope(
    {
      Escape: () => {
        dismissComposerStep();
        return true;
      },
      Enter: () => {
        commitComposerStep();
        return true;
      },
      ArrowLeft: () => {
        moveComposerStep(-1);
        return true;
      },
      ArrowRight: () => {
        moveComposerStep(1);
        return true;
      },
      ArrowUp: () => {
        moveComposerStep(isCalendar ? -7 : -columns);
        return true;
      },
      ArrowDown: () => {
        moveComposerStep(isCalendar ? 7 : columns);
        return true;
      },
    },
    {
      name: "composer-overlay",
      isolate: true,
      enabled: Boolean(pending),
    },
  );

  const rect = pending?.rect ?? null;
  const anchor = useMemo(() => {
    if (!rect) return null;
    return { getBoundingClientRect: () => rect };
  }, [rect]);

  // Off-screen anchors have no valid rect; showing at the last position would
  // float the panel over unrelated text.
  if (!pending || !anchor) return null;

  const { request, highlight, date } = pending;
  const { step } = request;

  return (
    <Popover
      open
      onOpenChange={(open) => {
        if (!open) dismissComposerStep();
      }}
    >
      <PopoverContent
        anchor={anchor}
        side="bottom"
        align="start"
        sideOffset={6}
        initialFocus={false}
        finalFocus={false}
        className={cn(
          "w-[248px] gap-0 overflow-hidden rounded-[var(--sat-radius-md)] border p-0 ring-0",
          "border-[var(--sat-editor-popover-border)] bg-[var(--sat-editor-popover-bg)]",
          "text-[var(--sat-editor-popover-text)] shadow-[var(--sat-shadow-lg)]",
        )}
        role="dialog"
        aria-label={step.title}
        // Presses inside the panel must never move focus off the editor: an
        // unfocused CodeMirror paints no caret, and typing would stop landing.
        onMouseDown={(event) => event.preventDefault()}
      >
        <div className="flex items-center justify-between gap-2 px-3 pt-2 pb-1">
          <span className="sat-type-compact font-medium text-[var(--sat-editor-popover-muted)]">
            {step.title}
          </span>
          {request.draft.length > 0 && (
            <span className="sat-type-micro truncate text-[var(--sat-editor-popover-muted)]">
              {request.draft.join(" · ")}
            </span>
          )}
        </div>

        {step.surface === "calendar" ? (
          <Calendar
            mode="single"
            month={parseIsoDate(date)}
            selected={parseIsoDate(date)}
            onMonthChange={setComposerMonth}
            onDayClick={(day) => chooseComposerStep(formatIsoDate(day))}
            showOutsideDays={false}
            classNames={CALENDAR_CLASS_NAMES}
            components={{ DayButton: ComposerDayButton }}
            style={{ "--cell-radius": "var(--sat-radius-sm)" } as CSSProperties}
            className="px-1.5 pb-1"
          />
        ) : (
          <div
            role="listbox"
            aria-label={step.title}
            className={cn(
              "grid gap-0.5 px-1.5 pb-1.5",
              step.surface === "grid" ? "grid-cols-2" : "grid-cols-1",
            )}
          >
            {step.options.map((option, index) => {
              const Icon = option.icon ? OPTION_ICONS[option.icon] : null;
              return (
                <div
                  key={option.id}
                  role="option"
                  tabIndex={-1}
                  aria-selected={index === highlight}
                  onClick={() => chooseComposerStep(option.id)}
                  onMouseDown={(event) => event.preventDefault()}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") chooseComposerStep(option.id);
                  }}
                  className={cn(
                    ROW_BASE,
                    "cursor-pointer select-none",
                    index === highlight ? ROW_SELECTED : ROW_IDLE,
                  )}
                >
                  {Icon && (
                    <Icon
                      size={13}
                      stroke={2}
                      className="shrink-0 opacity-70"
                    />
                  )}
                  <span className="truncate">{option.label}</span>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 border-t border-[var(--sat-editor-popover-border)] px-2.5 py-1.5">
          <span className="flex items-center gap-3 sat-type-micro font-medium text-[var(--sat-editor-popover-muted)]">
            {isCalendar ? (
              <>
                <span className="flex items-center gap-1">
                  <IconArrowLeft size={10} />
                  <IconArrowRight size={10} />
                  <span>day</span>
                </span>
                <span className="flex items-center gap-1">
                  <IconArrowUp size={10} />
                  <IconArrowDown size={10} />
                  <span>week</span>
                </span>
              </>
            ) : (
              <span className="flex items-center gap-1">
                <IconArrowUp size={10} />
                <IconArrowDown size={10} />
                <span>move</span>
              </span>
            )}
          </span>
          <span className="flex items-center gap-1">
            <span className={KEYCAP}>
              <IconCornerDownLeft size={10} />
            </span>
            <span className={cn(KEYCAP, "uppercase")}>esc</span>
          </span>
        </div>
      </PopoverContent>
    </Popover>
  );
}
