/**
 * Board settings popover (ADR-042 §2.8): local display prefs only — new-card
 * position, lane width, hide dates/tags. The `%% kanban:settings` codeblock
 * is read-only verbatim in v1 and never touched here.
 */

import { Icon } from "@workspace/ui/components/icons";
import { useShallow } from "zustand/react/shallow";
import { Button } from "@workspace/ui/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/ui/popover";
import { Switch } from "@workspace/ui/components/ui/switch";
import { cn } from "@workspace/ui/lib/utils";
import {
  useBoardPrefsStore,
  type LaneWidth,
  type NewCardPosition,
} from "../store";

const LANE_WIDTHS: Array<{ label: string; value: LaneWidth }> = [
  { label: "Narrow", value: 240 },
  { label: "Default", value: 280 },
  { label: "Wide", value: 320 },
];
export interface KanbanSettingsProps {
  /** Bottom-right floating action button (board chrome) instead of a
   * toolbar ghost icon. */
  floating?: boolean;
}

export function KanbanSettings({ floating = false }: KanbanSettingsProps) {
  const {
    newCardPosition,
    laneWidth,
    hideDates,
    hideTags,
    setNewCardPosition,
    setLaneWidth,
    setHideDates,
    setHideTags,
  } = useBoardPrefsStore(
    useShallow((s) => ({
      newCardPosition: s.newCardPosition,
      laneWidth: s.laneWidth,
      hideDates: s.hideDates,
      hideTags: s.hideTags,
      setNewCardPosition: s.setNewCardPosition,
      setLaneWidth: s.setLaneWidth,
      setHideDates: s.setHideDates,
      setHideTags: s.setHideTags,
    })),
  );

  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant={floating ? "sat-primary" : "ghost"}
            size="icon"
            aria-label="Board settings"
            className={cn(floating && "h-10 w-10 rounded-full shadow-lg")}
          >
            <Icon name="settings" className="h-4 w-4" />
          </Button>
        }
      />
      <PopoverContent className="w-64" align="end">
        <div className="flex items-center justify-between">
          <span className="sat-type-compact font-medium text-[var(--sat-text-secondary)]">
            New cards
          </span>
          <div className="flex overflow-hidden rounded-md border border-[var(--sat-layout-border)]">
            {(["append", "prepend"] as NewCardPosition[]).map((pos) => (
              <Button
                key={pos}
                type="button"
                size="xs"
                variant={newCardPosition === pos ? "sat-primary" : "ghost"}
                onClick={() => setNewCardPosition(pos)}
                className={cn(
                  "rounded-none",
                  newCardPosition !== pos &&
                    "text-[var(--sat-text-secondary)] hover:text-[var(--sat-text-primary)]",
                )}
              >
                {pos === "append" ? "Bottom" : "Top"}
              </Button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between">
          <span className="sat-type-compact font-medium text-[var(--sat-text-secondary)]">
            Lane width
          </span>
          <div className="flex overflow-hidden rounded-md border border-[var(--sat-layout-border)]">
            {LANE_WIDTHS.map(({ label, value }) => (
              <Button
                key={value}
                type="button"
                size="xs"
                variant={laneWidth === value ? "sat-primary" : "ghost"}
                onClick={() => setLaneWidth(value)}
                className={cn(
                  "rounded-none",
                  laneWidth !== value &&
                    "text-[var(--sat-text-secondary)] hover:text-[var(--sat-text-primary)]",
                )}
              >
                {label}
              </Button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between">
          <span className="sat-type-compact font-medium text-[var(--sat-text-secondary)]">
            Hide dates
          </span>
          <Switch.Root aria-label="Hide dates" checked={hideDates} onCheckedChange={setHideDates}>
            <Switch.Thumb />
          </Switch.Root>
        </div>

        <div className="flex items-center justify-between">
          <span className="sat-type-compact font-medium text-[var(--sat-text-secondary)]">
            Hide tags
          </span>
          <Switch.Root aria-label="Hide tags" checked={hideTags} onCheckedChange={setHideTags}>
            <Switch.Thumb />
          </Switch.Root>
        </div>
      </PopoverContent>
    </Popover>
  );
}
