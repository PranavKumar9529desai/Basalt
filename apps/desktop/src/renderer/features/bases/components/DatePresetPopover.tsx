import { useState, type ReactNode } from "react";
import { Button } from "@workspace/ui/components/ui/button";
import { Popover, PopoverContent } from "@workspace/ui/components/ui/popover";
import { DATE_PRESETS } from "../lib/datePresets";

export { isTaskDateField, presetDateValue } from "../lib/datePresets";

export interface DatePresetPopoverProps {
  open: boolean;
  onOpenChange: (open: boolean, reason?: string) => void;
  columnName: string;
  onPick: (days: number | null) => void;
  children: ReactNode;
}

/** Quick-pick date presets above the native date input of a task date cell. */
export function DatePresetPopover({
  open,
  onOpenChange,
  columnName,
  onPick,
  children,
}: DatePresetPopoverProps) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen, eventDetails) => onOpenChange(nextOpen, eventDetails.reason)}
    >
      <span ref={setAnchor} className="block w-full">
        {children}
      </span>
      <PopoverContent
        anchor={anchor ?? undefined}
        side="top"
        align="start"
        aria-label={`Date presets for ${columnName}`}
        className="flex-row gap-1 p-2.5 data-open:animate-none"
      >
        {DATE_PRESETS.map((preset) => (
          <Button
            key={preset.label}
            type="button"
            variant="ghost"
            size="xs"
            className="sat-type-compact"
            onPointerDown={(event) => event.preventDefault()}
            onClick={(event) => {
              event.stopPropagation();
              onPick(preset.days);
            }}
          >
            {preset.label}
          </Button>
        ))}
      </PopoverContent>
    </Popover>
  );
}
