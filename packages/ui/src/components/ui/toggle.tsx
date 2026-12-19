import {
  Toggle as TogglePrimitive,
  ToggleGroup as ToggleGroupPrimitive,
  ToggleIcon as ToggleIconPrimitive,
  createToggleController,
  createToggleGroupController,
  type ToggleController,
  type ToggleGroupController,
  type ToggleGroupOrientation,
  type ToggleGroupValueChangeReason,
  type TogglePressedChangeReason,
} from "@ui-sdk/react/toggle";
import { cn } from "@workspace/ui/lib/utils";
import type * as React from "react";
import type { ChangeDetails, PartRender } from "./popup-placement";

export type { ToggleGroupValueChangeReason, TogglePressedChangeReason };

export type ToggleSize =
  | "default"
  | "sm"
  | "lg"
  | "xs"
  | "icon"
  | "icon-sm"
  | "icon-xs";

export interface ToggleStateProps {
  pressed: boolean;
  disabled: boolean;
}

export interface ToggleIconStateProps {
  mirror: boolean;
}

export interface ToggleGroupStateProps {
  value: string[];
  multiple: boolean;
  disabled: boolean;
  orientation: ToggleGroupOrientation;
}

const TOGGLE_BASE_CLASS =
  "inline-flex shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-[5px] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] sat-type-body font-normal text-[var(--sat-text-secondary)] outline-hidden select-none transition-all hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] focus-visible:ring-[length:var(--sat-focus-width)] focus-visible:ring-[var(--sat-control-focus-ring)] data-[pressed]:border-[var(--sat-accent-primary)] data-[pressed]:bg-[var(--sat-accent-primary)] data-[pressed]:text-[var(--sat-text-inverse)] data-[disabled]:opacity-50";

/** Geometry copied 1:1 from button.tsx so a Toggle and a Button line up. */
const TOGGLE_SIZE_CLASS: Record<ToggleSize, string> = {
  default: "h-[30px] gap-1.5 px-3",
  sm: "h-7 gap-1 rounded-[min(var(--radius-md),12px)] px-2.5 sat-type-body",
  lg: "h-9 gap-1.5 px-2.5",
  xs: "h-6 gap-1 rounded-[min(var(--radius-md),10px)] px-2 sat-type-compact",
  icon: "size-8",
  "icon-sm": "size-7 rounded-[min(var(--radius-md),12px)]",
  "icon-xs": "size-6 rounded-[min(var(--radius-md),10px)]",
};

const TOGGLE_GROUP_CLASS =
  "inline-flex items-center gap-1 data-[orientation=vertical]:flex-col";

export interface ToggleProps
  extends Omit<
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    "value" | "defaultValue" | "onChange" | "onSelect"
  > {
  ref?: React.Ref<HTMLButtonElement>;
  pressed?: boolean;
  defaultPressed?: boolean;
  onPressedChange?: (
    pressed: boolean,
    details: ChangeDetails<TogglePressedChangeReason>,
  ) => void;
  value?: string;
  focusableWhenDisabled?: boolean;
  controller?: ToggleController;
  size?: ToggleSize;
  render?: PartRender<ToggleStateProps>;
}

function Toggle({
  className,
  size = "default",
  pressed,
  defaultPressed,
  onPressedChange,
  value,
  focusableWhenDisabled,
  controller,
  render,
  children,
  ...props
}: ToggleProps) {
  return (
    <TogglePrimitive
      controller={controller}
      render={render}
      className={cn(TOGGLE_BASE_CLASS, TOGGLE_SIZE_CLASS[size], className)}
      pressed={pressed}
      defaultPressed={defaultPressed}
      onPressedChange={
        onPressedChange
          ? (next, details) => onPressedChange(next, details)
          : undefined
      }
      value={value}
      focusableWhenDisabled={focusableWhenDisabled}
      {...props}
    >
      {children}
    </TogglePrimitive>
  );
}

export interface ToggleIconProps
  extends Omit<React.HTMLAttributes<HTMLSpanElement>, "children"> {
  mirror?: boolean;
  render?: PartRender<ToggleIconStateProps>;
}

function ToggleIcon({ className, mirror, render, ...props }: ToggleIconProps) {
  return (
    <ToggleIconPrimitive
      mirror={mirror}
      render={render}
      className={className}
      {...props}
    />
  );
}

export interface ToggleGroupProps<T extends string = string>
  extends Omit<
    React.HTMLAttributes<HTMLDivElement>,
    "defaultValue" | "onChange" | "onSelect" | "children"
  > {
  value?: T[];
  defaultValue?: T[];
  onValueChange?: (
    value: T[],
    details: ChangeDetails<ToggleGroupValueChangeReason>,
  ) => void;
  multiple?: boolean;
  deselectable?: boolean;
  disabled?: boolean;
  orientation?: ToggleGroupOrientation;
  loop?: boolean;
  /** Accessible name for the group; rendered as its aria-label. */
  name: string;
  controller?: ToggleGroupController<T>;
  render?: PartRender<ToggleGroupStateProps>;
  children?: React.ReactNode;
}

function ToggleGroup<T extends string = string>({
  className,
  value,
  defaultValue,
  onValueChange,
  multiple,
  deselectable,
  disabled,
  orientation,
  loop,
  name,
  controller,
  render,
  children,
  ...props
}: ToggleGroupProps<T>) {
  return (
    <ToggleGroupPrimitive<T>
      controller={controller}
      render={render}
      className={cn(TOGGLE_GROUP_CLASS, className)}
      aria-label={name}
      value={value}
      defaultValue={defaultValue}
      onValueChange={
        onValueChange
          ? (next, details) => onValueChange(next, details)
          : undefined
      }
      multiple={multiple}
      deselectable={deselectable}
      disabled={disabled}
      orientation={orientation}
      loop={loop}
      {...props}
    >
      {children}
    </ToggleGroupPrimitive>
  );
}

export function toggleClassName(
  size: ToggleSize = "default",
  className?: string,
): string {
  return cn(TOGGLE_BASE_CLASS, TOGGLE_SIZE_CLASS[size], className);
}

export {
  Toggle,
  ToggleGroup,
  ToggleIcon,
  createToggleController,
  createToggleGroupController,
};