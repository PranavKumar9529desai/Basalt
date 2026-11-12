/* eslint-disable jsx-a11y/prefer-tag-over-role -- ADR-099 requires a non-modal
   dialog/listbox anchored to a document position. Native <dialog> is modal and
   focus-trapping, and <select>/<datalist> cannot render a calendar or grid. */
import { useEffect, useMemo, useState } from "react";
import { Button } from "@workspace/ui/components/ui/button";
import { Calendar } from "@workspace/ui/components/ui/calendar";
import {
  Popover,
  PopoverContent,
} from "@workspace/ui/components/ui/popover";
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
  const isCalendar = pending?.request.step.surface === "calendar";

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
        className="w-auto min-w-[248px] gap-0 p-0"
        role="dialog"
        aria-label={step.title}
      >
        <div className="flex items-center justify-between gap-3 px-3 py-2">
          <span className="sat-type-body font-medium text-[var(--sat-text-primary)]">
            {step.title}
          </span>
          {step.surface === "calendar" ? (
            <span className="sat-type-compact text-[var(--sat-text-secondary)]">
              {parseIsoDate(date).toLocaleDateString(undefined, {
                weekday: "short",
                month: "short",
                day: "numeric",
              })}
            </span>
          ) : (
            request.draft.length > 0 && (
              <span className="sat-type-micro text-[var(--sat-text-muted)]">
                {request.draft.join(" · ")}
              </span>
            )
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
            className="px-2"
          />
        ) : (
          <div
            role="listbox"
            aria-label={step.title}
            className={
              step.surface === "list"
                ? "flex flex-col gap-0.5 px-2 pb-2"
                : "flex flex-wrap gap-1 px-2 pb-2"
            }
          >
            {step.options.map((option, index) => (
              <Button
                key={option.id}
                role="option"
                aria-selected={index === highlight}
                variant={index === highlight ? "secondary" : "ghost"}
                size="sm"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => chooseComposerStep(option.id)}
                className="justify-start gap-2"
              >
                {option.detail && <span>{option.detail}</span>}
                <span>{option.label}</span>
              </Button>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between gap-3 border-t border-[var(--sat-layout-border)] px-3 py-1.5">
          <span className="sat-type-micro text-[var(--sat-text-muted)]">
            {step.surface === "calendar"
              ? "← → day · ↑ ↓ week"
              : "↑ ↓ move"}
          </span>
          <span className="sat-type-micro text-[var(--sat-text-muted)]">
            Enter · Esc
          </span>
        </div>
      </PopoverContent>
    </Popover>
  );
}
