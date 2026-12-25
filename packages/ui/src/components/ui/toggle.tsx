// Pure non-React compatibility surface. Legacy React component removed (Stage 4).
import { cn } from "@workspace/ui/lib/utils";

export type ToggleGroupValueChangeReason = string;
export type TogglePressedChangeReason = string;
export type ToggleGroupOrientation = "horizontal" | "vertical";
export type ToggleSize = "default" | "sm" | "lg" | "xs" | "icon" | "icon-sm" | "icon-xs";

export interface ToggleStateProps { pressed: boolean; disabled: boolean; }
export interface ToggleIconStateProps { mirror: boolean; }
export interface ToggleGroupStateProps { value: string[]; multiple: boolean; disabled: boolean; orientation: ToggleGroupOrientation; }
export type ToggleProps = Record<string, unknown> & { size?: ToggleSize; className?: string };
export type ToggleIconProps = Record<string, unknown>;
export type ToggleGroupProps<T extends string = string> = Record<string, unknown> & { value?: T | null };

const TOGGLE_BASE_CLASS =
  "inline-flex shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-[5px] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] sat-type-body font-normal text-[var(--sat-text-secondary)] outline-hidden select-none transition-all hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] focus-visible:ring-[length:var(--sat-focus-width)] focus-visible:ring-[var(--sat-control-focus-ring)] data-[pressed]:border-[var(--sat-accent-primary)] data-[pressed]:bg-[var(--sat-accent-primary)] data-[pressed]:text-[var(--sat-text-inverse)] data-[disabled]:opacity-50";
const TOGGLE_SIZE_CLASS: Record<ToggleSize, string> = {
  default: "h-[30px] gap-1.5 px-3",
  sm: "h-7 gap-1 rounded-[min(var(--radius-md),12px)] px-2.5 sat-type-body",
  lg: "h-9 gap-1.5 px-2.5",
  xs: "h-6 gap-1 rounded-[min(var(--radius-md),10px)] px-2 sat-type-compact",
  icon: "size-8",
  "icon-sm": "size-7 rounded-[min(var(--radius-md),12px)]",
  "icon-xs": "size-6 rounded-[min(var(--radius-md),10px)]",
};

export function toggleClassName(size: ToggleSize = "default", className?: string): string {
  return cn(TOGGLE_BASE_CLASS, TOGGLE_SIZE_CLASS[size], className);
}
export function Toggle(_props: ToggleProps): null { return null; }
export function ToggleIcon(_props: ToggleIconProps): null { return null; }
export function ToggleGroup<T extends string = string>(_props: ToggleGroupProps<T>): null { return null; }
export function createToggleController(): Record<string, unknown> { return {}; }
export function createToggleGroupController(): Record<string, unknown> { return {}; }
