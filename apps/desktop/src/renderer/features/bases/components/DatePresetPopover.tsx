import { useState, type ReactNode } from "react";
import { Button } from "@workspace/ui/components/ui/button";
import { Popover, PopoverContent } from "@workspace/ui/components/ui/popover";

const TASK_DATE_FIELDS: ReadonlySet<string> = new Set([
  "due",
  "scheduled",
  "start",
  "created",
  "completion",
]);

const DATE_PRESETS: readonly { label: string; days: number | null }[] = [
  { label: "Today", days: 0 },
  { label: "Tomorrow", days: 1 },
  { label: "Next week", days: 7 },
  { label: "Clear", days: null },
];

export function isTaskDateField(field: string): boolean {
  return TASK_DATE_FIELDS.has(field);
}

export function presetDateValue(propType: string, draft: string, days: number): string {
  const now = new Date();
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  const pad = (value: number) => String(value).padStart(2, "0");
  const date = `${target.getFullYear()}-${pad(target.getMonth() + 1)}-${pad(target.getDate())}`;
  if (propType !== "datetime") return date;
  const time = draft.match(/T(\d{2}:\d{2})/)?.[1] ?? "09:00";
  return `${date}T${time}`;
}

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
        className="flex-row gap-1 p-1.5 data-open:animate-none"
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
