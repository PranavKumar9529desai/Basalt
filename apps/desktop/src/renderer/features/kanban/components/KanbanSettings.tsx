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
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@workspace/ui/components/ui/segmented-control";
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
            variant={floating ? "default" : "ghost"}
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
          <SegmentedControl
            name="new-card-position"
            aria-label="New cards position"
            value={newCardPosition}
            onValueChange={setNewCardPosition}
          >
            {(["append", "prepend"] as NewCardPosition[]).map((pos) => (
              <SegmentedControlItem key={pos} value={pos}>
                {pos === "append" ? "Bottom" : "Top"}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        </div>

        <div className="flex items-center justify-between">
          <span className="sat-type-compact font-medium text-[var(--sat-text-secondary)]">
            Lane width
          </span>
          <SegmentedControl
            name="lane-width"
            aria-label="Lane width"
            value={String(laneWidth)}
            onValueChange={(next) => setLaneWidth(Number(next) as LaneWidth)}
          >
            {LANE_WIDTHS.map(({ label, value }) => (
              <SegmentedControlItem key={value} value={String(value)}>
                {label}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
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
