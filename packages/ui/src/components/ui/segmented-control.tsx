// Pure non-React compatibility surface. Legacy React component removed (Stage 4).
import { cn } from "@workspace/ui/lib/utils";

export type SegmentedControlOrientation = "horizontal" | "vertical";
export type SegmentedControlValueChangeReason = string;
export type SegmentedControlSize = "sm" | "default";

export interface SegmentedControlStateProps {
  value: string | null;
  disabled: boolean;
  readOnly: boolean;
  required: boolean;
  orientation: SegmentedControlOrientation;
}
export interface SegmentedControlItemStateProps {
  checked: boolean; disabled: boolean; readOnly: boolean; required: boolean;
}
export interface SegmentedControlIndicatorStateProps {
  value: string | null; orientation: SegmentedControlOrientation; direction: string;
}
export type SegmentedControlProps<T extends string = string> = Record<string, unknown> & { value?: T | null; className?: string; size?: SegmentedControlSize };
export type SegmentedControlItemProps = Record<string, unknown>;
export type SegmentedControlIndicatorProps = Record<string, unknown>;

const SEGMENTED_CONTROL_ROOT_CLASS =
  "relative isolate inline-flex items-center gap-0.5 rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] p-0.5 data-[orientation=vertical]:flex-col";
const SEGMENTED_CONTROL_ITEM_CLASS =
  "relative z-10 inline-flex select-none items-center justify-center gap-1 whitespace-nowrap rounded-[var(--sat-radius-sm)] bg-transparent text-[var(--sat-text-secondary)] outline-hidden transition-colors hover:text-[var(--sat-text-primary)] focus-visible:ring-[length:var(--sat-focus-width)] focus-visible:ring-[var(--sat-control-focus-ring)] data-[checked]:text-[var(--sat-text-primary)] data-[disabled]:opacity-50";
const SEGMENTED_CONTROL_ITEM_SIZE_CLASS: Record<
  SegmentedControlSize,
  string
> = {
  sm: "h-6 px-2 sat-type-compact",
  default: "h-[30px] px-3 sat-type-body",
};
const SEGMENTED_CONTROL_INDICATOR_CLASS =
  "pointer-events-none absolute top-(--segmented-control-indicator-top) left-(--segmented-control-indicator-left) h-(--segmented-control-indicator-height) w-(--segmented-control-indicator-width) rounded-[var(--sat-radius-sm)] bg-[var(--sat-surface-4)] opacity-0 shadow-sm transition-[top,left,width,height,opacity] duration-200 data-[visible]:opacity-100 motion-reduce:transition-none";

export function segmentedControlRootClassName(className?: string): string {
  return cn(SEGMENTED_CONTROL_ROOT_CLASS, className);
}
export function segmentedControlItemClassName(size: SegmentedControlSize = "sm", className?: string): string {
  return cn(SEGMENTED_CONTROL_ITEM_CLASS, SEGMENTED_CONTROL_ITEM_SIZE_CLASS[size], className);
}
export function segmentedControlIndicatorClassName(className?: string): string {
  return cn(SEGMENTED_CONTROL_INDICATOR_CLASS, className);
}
export function SegmentedControl<T extends string = string>(_props: SegmentedControlProps<T>): null { return null; }
export function SegmentedControlItem(_props: SegmentedControlItemProps): null { return null; }
export function SegmentedControlIndicator(_props: SegmentedControlIndicatorProps): null { return null; }
export function createSegmentedControlController(): Record<string, unknown> { return {}; }
