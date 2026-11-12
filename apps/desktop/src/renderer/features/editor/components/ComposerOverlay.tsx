/* eslint-disable jsx-a11y/prefer-tag-over-role -- ADR-099 requires a non-modal
   dialog/listbox anchored to a document position. Native <dialog> is modal and
   focus-trapping, and <select>/<datalist> cannot render a calendar or grid. */
import { useEffect, useMemo, useState } from "react";
import {
  IconCheck,
  IconChevronDown,
  IconChevronUp,
  IconChevronsDown,
  IconChevronsUp,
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
import type { ComposerStepRequest } from "@workspace/editor";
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

/** Solid swatch dot per highlight color; `default` stays hollow. */
const SWATCH_COLORS: Record<string, string> = {
  red: "var(--sat-accent-red)",
  orange: "var(--sat-accent-orange)",
  yellow: "var(--sat-accent-yellow)",
  green: "var(--sat-accent-green)",
  blue: "var(--sat-accent-blue)",
  purple: "var(--sat-accent-purple)",
};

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

const ROW_BASE =
  "flex h-7 min-w-0 flex-1 items-center gap-2 rounded-[var(--sat-radius-sm)] px-2 text-left sat-type-body transition-colors";
const ROW_SELECTED =
  "bg-[var(--sat-surface-3)] font-medium text-[var(--sat-text-primary)]";
const ROW_IDLE =
  "text-[var(--sat-text-primary)] hover:text-[var(--sat-text-primary)]";

function ComposerRow({
  option,
  selected,
  active,
  onPick,
}: {
  option: ComposerStepRequest["step"]["options"][number];
  selected: boolean;
  active: boolean;
  onPick: () => void;
}) {
  const Icon = option.icon ? OPTION_ICONS[option.icon] : null;
  return (
    <div
      role="option"
      tabIndex={-1}
      aria-selected={selected}
      onClick={onPick}
      onMouseDown={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (event.key === "Enter") onPick();
      }}
      className={cn(
        ROW_BASE,
        "cursor-pointer select-none",
        selected ? ROW_SELECTED : ROW_IDLE,
      )}
    >
      {option.swatch ? (
        <span
          className="size-3.5 shrink-0 rounded-full"
          style={{
            backgroundColor: SWATCH_COLORS[option.swatch] ?? "transparent",
            // `default` is the only hollow swatch; filled dots need no ring.
            boxShadow:
              option.swatch === "default"
                ? "inset 0 0 0 1px var(--sat-layout-border)"
                : "none",
          }}
        />
      ) : (
        Icon && <Icon size={13} stroke={2} className="shrink-0 opacity-70" />
      )}
      <span className="truncate">{option.label}</span>
      {active && (
        <IconCheck
          size={12}
          className="ml-auto shrink-0 text-[var(--sat-accent-fill)]"
        />
      )}
    </div>
  );
}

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
        moveComposerStep(isCalendar ? -7 : -1);
        return true;
      },
      ArrowDown: () => {
        moveComposerStep(isCalendar ? 7 : 1);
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
          // The calendar needs seven 32px cells; every other step is a list.
          step.surface === "calendar" ? "w-[248px]" : "w-[168px]",
          "gap-0 overflow-hidden rounded-[var(--sat-radius-md)] border p-0 ring-0",
          "border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)]",
          "text-[var(--sat-text-primary)] shadow-[var(--sat-shadow-md)]",
        )}
        role="dialog"
        aria-label={step.title}
        // Presses inside the panel must never move focus off the editor: an
        // unfocused CodeMirror paints no caret, and typing would stop landing.
        onMouseDown={(event) => event.preventDefault()}
      >
        {(step.title || request.draft.length > 0) && (
          <div className="flex items-center justify-between gap-2 px-3 pt-2 pb-1">
            {step.title && (
              <span className="sat-type-compact font-medium text-[var(--sat-text-muted)]">
                {step.title}
              </span>
            )}
            {request.draft.length > 0 && (
              <span className="sat-type-micro truncate text-[var(--sat-text-muted)]">
                {request.draft.join(" · ")}
              </span>
            )}
          </div>
        )}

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
            className="grid grid-cols-1 gap-0.5 px-1.5 pb-1.5"
          >
            {step.options.map((option, index) => (
              <ComposerRow
                key={option.id}
                option={option}
                selected={index === highlight}
                active={
                  step.surface === "swatches" && option.id === step.value
                }
                onPick={() => chooseComposerStep(option.id)}
              />
            ))}
          </div>
        )}

      </PopoverContent>
    </Popover>
  );
}
