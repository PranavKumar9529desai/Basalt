/* eslint-disable jsx-a11y/prefer-tag-over-role -- ADR-099 requires a non-modal
   dialog/listbox anchored to a document position. Native <dialog> is modal and
   focus-trapping, and <select>/<datalist> cannot render a calendar or a grid. */
import { useEffect, useMemo, useState } from "react";
import { Popover, PopoverContent } from "@workspace/ui/components/ui/popover";
import { cn } from "@workspace/ui/lib/utils";
import { useKeybindingScope } from "@workspace/keybindings/react";
import {
  chooseComposerStep,
  commitComposerStep,
  dismissComposerStep,
  formatIsoDate,
  getComposerStep,
  hoverComposerStep,
  moveComposerStep,
  parseIsoDate,
  setComposerMonth,
  subscribeComposerStep,
} from "../lib/composerOverlay";
import { ComposerCalendar } from "./ComposerCalendar";
import { ComposerGrid } from "./ComposerGrid";
import { ComposerOptionRow } from "./ComposerOptionRow";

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

  // The popover refuses dismissals while it is not dismissible, so the
  // palette restores the one it still wants: losing the window closes it.
  useEffect(() => {
    const dismiss = () => dismissComposerStep();
    window.addEventListener("blur", dismiss);
    return () => window.removeEventListener("blur", dismiss);
  }, []);

  const pending = getComposerStep();
  const isCalendar = pending?.request.step.surface === "calendar";
  const gridColumns =
    pending?.request.step.surface === "grid"
      ? (pending.request.step.gridColumns ?? 8)
      : 1;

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
        moveComposerStep(isCalendar ? -7 : -gridColumns);
        return true;
      },
      ArrowDown: () => {
        moveComposerStep(isCalendar ? 7 : gridColumns);
        return true;
      },
    },
    {
      name: "composer-overlay",
      isolate: true,
      // No rect = the panel is hidden (anchor scrolled away); it must not keep
      // stealing Enter/Escape/shortcuts while it is not on screen.
      enabled: Boolean(pending?.rect),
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
  const headerValue =
    step.surface === "grid"
      ? step.options[highlight]?.label
      : request.draft.length > 0
        ? request.draft.join(" · ")
        : undefined;

  return (
    <Popover
      open
      // A pick hands focus back to the editor, which the popover would read
      // as focus leaving and close on, cancelling the step the pick just
      // opened. Deliberate dismissals (Escape, an outside press) still
      // arrive through onDismissAttempt.
      dismissible={false}
      onDismissAttempt={() => dismissComposerStep()}
      onOpenChange={(open) => {
        if (!open) dismissComposerStep();
      }}
    >
      <PopoverContent
        anchor={anchor}
        side="bottom"
        align="start"
        sideOffset={6}
        initialFocus="none"
        finalFocus="none"
        className={cn(
          // The palette hugs its rows: a fixed width left a dead gutter on
          // short steps. The calendar needs seven 32px cells, so it stays fixed.
          step.surface === "calendar"
            ? "w-[248px]"
            : "w-fit min-w-[140px] max-w-[280px]",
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
        {(step.title || headerValue) && (
          <div className="flex items-center justify-between gap-2 px-3 pt-2 pb-1">
            {step.title && (
              <span className="sat-type-compact font-medium text-[var(--sat-text-muted)]">
                {step.title}
              </span>
            )}
            {headerValue && (
              <span className="sat-type-compact truncate font-medium tabular-nums text-[var(--sat-text-primary)]">
                {headerValue}
              </span>
            )}
          </div>
        )}

        {step.surface === "calendar" ? (
          <ComposerCalendar
            month={parseIsoDate(date)}
            onMonthChange={setComposerMonth}
            onDayClick={(day) => chooseComposerStep(formatIsoDate(day))}
          />
        ) : step.surface === "grid" ? (
          <ComposerGrid
            options={step.options}
            columns={step.gridColumns ?? 8}
            highlight={highlight}
            onHover={hoverComposerStep}
            onPick={chooseComposerStep}
          />
        ) : (
          <div
            role="listbox"
            aria-label={step.title}
            className="grid grid-cols-1 gap-0.5 px-1.5 pb-1.5"
          >
            {step.options.map((option, index) => (
              <ComposerOptionRow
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
