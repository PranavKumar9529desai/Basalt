import {
  SegmentedControl as SegmentedControlPrimitive,
  SegmentedControlIndicator as SegmentedControlIndicatorPrimitive,
  SegmentedControlItem as SegmentedControlItemPrimitive,
  createSegmentedControlController,
  type SegmentedControlController,
  type SegmentedControlOrientation,
  type SegmentedControlValueChangeReason,
} from "@ui-sdk/react/segmented-control";
import { cn } from "@workspace/ui/lib/utils";
import * as React from "react";
import type { ChangeDetails, PartRender } from "./popup-placement";

export type { SegmentedControlOrientation, SegmentedControlValueChangeReason };

export type SegmentedControlSize = "sm" | "default";

export interface SegmentedControlStateProps {
  value: string | null;
  disabled: boolean;
  readOnly: boolean;
  required: boolean;
  orientation: SegmentedControlOrientation;
}

export interface SegmentedControlItemStateProps {
  checked: boolean;
  disabled: boolean;
  readOnly: boolean;
  required: boolean;
}

export interface SegmentedControlIndicatorStateProps {
  value: string | null;
  orientation: SegmentedControlOrientation;
  direction: string;
}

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

/** Size travels from the root to its items; items take no size prop. */
const SegmentedControlSizeContext =
  React.createContext<SegmentedControlSize>("sm");

export interface SegmentedControlProps<T extends string = string>
  extends Omit<
    React.HTMLAttributes<HTMLDivElement>,
    "defaultValue" | "onChange" | "onSelect" | "children"
  > {
  ref?: React.Ref<HTMLDivElement>;
  value?: T | null;
  defaultValue?: T | null;
  /** Null (vendor deselect/reset) is swallowed: there is no deselect gesture here. */
  onValueChange?: (
    value: T,
    details: ChangeDetails<SegmentedControlValueChangeReason>,
  ) => void;
  name: string;
  size?: SegmentedControlSize;
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  form?: string;
  loop?: boolean;
  orientation?: SegmentedControlOrientation;
  controller?: SegmentedControlController<T>;
  render?: PartRender<SegmentedControlStateProps>;
  children?: React.ReactNode;
}

function hasExplicitIndicator(children: React.ReactNode): boolean {
  let found = false;
  React.Children.forEach(children, (child) => {
    if (React.isValidElement(child) && child.type === SegmentedControlIndicator) {
      found = true;
    }
  });
  return found;
}

function SegmentedControl<T extends string = string>({
  className,
  size = "sm",
  value,
  defaultValue,
  onValueChange,
  name,
  controller,
  render,
  children,
  ...props
}: SegmentedControlProps<T>) {
  return (
    <SegmentedControlSizeContext.Provider value={size}>
      <SegmentedControlPrimitive<T>
        controller={controller}
        render={render}
        className={cn(SEGMENTED_CONTROL_ROOT_CLASS, className)}
        name={name}
        value={value}
        defaultValue={defaultValue}
        onValueChange={
          onValueChange
            ? (next, details) => {
                if (next !== null) onValueChange(next, details);
              }
            : undefined
        }
        {...props}
      >
        {hasExplicitIndicator(children) ? null : <SegmentedControlIndicator />}
        {children}
      </SegmentedControlPrimitive>
    </SegmentedControlSizeContext.Provider>
  );
}

export interface SegmentedControlItemProps
  extends Omit<
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    "value" | "onSelect" | "type"
  > {
  ref?: React.Ref<HTMLButtonElement>;
  value: string;
  disabled?: boolean;
  render?: PartRender<SegmentedControlItemStateProps>;
  children?: React.ReactNode;
}

function SegmentedControlItem({
  className,
  render,
  ...props
}: SegmentedControlItemProps) {
  const size = React.useContext(SegmentedControlSizeContext);
  return (
    <SegmentedControlItemPrimitive
      render={render}
      className={cn(
        SEGMENTED_CONTROL_ITEM_CLASS,
        SEGMENTED_CONTROL_ITEM_SIZE_CLASS[size],
        className,
      )}
      {...props}
    />
  );
}

export interface SegmentedControlIndicatorProps
  extends Omit<React.HTMLAttributes<HTMLSpanElement>, "children"> {
  render?: PartRender<SegmentedControlIndicatorStateProps>;
}

function SegmentedControlIndicator({
  className,
  render,
  ...props
}: SegmentedControlIndicatorProps) {
  return (
    <SegmentedControlIndicatorPrimitive
      render={render}
      className={cn(SEGMENTED_CONTROL_INDICATOR_CLASS, className)}
      {...props}
    />
  );
}

export function segmentedControlRootClassName(className?: string): string {
  return cn(SEGMENTED_CONTROL_ROOT_CLASS, className);
}

export function segmentedControlItemClassName(
  size: SegmentedControlSize = "sm",
  className?: string,
): string {
  return cn(SEGMENTED_CONTROL_ITEM_CLASS, SEGMENTED_CONTROL_ITEM_SIZE_CLASS[size], className);
}

export function segmentedControlIndicatorClassName(className?: string): string {
  return cn(SEGMENTED_CONTROL_INDICATOR_CLASS, className);
}

export {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
  createSegmentedControlController,
};
