import {
  Slider as SliderPrimitive,
  SliderControl as SliderControlPrimitive,
  SliderIndicator as SliderIndicatorPrimitive,
  SliderThumb as SliderThumbPrimitive,
  SliderTrack as SliderTrackPrimitive,
} from "@ui-sdk/react/slider";
import { cn } from "@workspace/ui/lib/utils";
import type * as React from "react";

// The seam is array-native: one thumb is a one-element array. UI SDK keeps
// the scalar shape for a single thumb, so the adapter converts at the seam.
export interface SliderRootProps
  extends Omit<
    React.HTMLAttributes<HTMLDivElement>,
    "defaultValue" | "onChange"
  > {
  value?: number[];
  defaultValue?: number[];
  onValueChange?: (value: number[]) => void;
  min?: number;
  max?: number;
  step?: number;
  largeStep?: number;
  orientation?: "horizontal" | "vertical";
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  name?: string;
  form?: string;
  children?: React.ReactNode;
}

function toVendorValue(
  value: number[] | undefined,
): number | number[] | undefined {
  return value?.length === 1 ? value[0] : value;
}

function toArrayValue(value: number | number[]): number[] {
  return Array.isArray(value) ? value : [value];
}

function SliderRoot({
  className,
  value,
  defaultValue,
  onValueChange,
  min,
  max,
  step,
  largeStep,
  orientation,
  disabled,
  readOnly,
  required,
  name,
  form,
  children,
  ...props
}: SliderRootProps) {
  return (
    <SliderPrimitive
      data-slot="slider"
      className={cn(
        "relative flex w-full touch-none select-none items-center",
        className,
      )}
      value={toVendorValue(value)}
      defaultValue={toVendorValue(defaultValue)}
      onValueChange={
        onValueChange
          ? (next) => onValueChange(toArrayValue(next))
          : undefined
      }
      min={min}
      max={max}
      step={step}
      largeStep={largeStep}
      orientation={orientation}
      disabled={disabled}
      readOnly={readOnly}
      required={required}
      name={name}
      form={form}
      {...props}
    >
      {children}
    </SliderPrimitive>
  );
}

export interface SliderControlProps
  extends React.HTMLAttributes<HTMLDivElement> {
  children?: React.ReactNode;
}

function SliderControl({ className, ...props }: SliderControlProps) {
  return (
    <SliderControlPrimitive
      data-slot="slider-control"
      className={cn("relative flex h-5 w-full items-center", className)}
      {...props}
    />
  );
}

export interface SliderTrackProps
  extends React.HTMLAttributes<HTMLDivElement> {
  children?: React.ReactNode;
}

function SliderTrack({ className, ...props }: SliderTrackProps) {
  return (
    <SliderTrackPrimitive
      data-slot="slider-track"
      className={cn(
        "relative h-1.5 w-full rounded-full bg-[var(--sat-surface-3)]",
        className,
      )}
      {...props}
    />
  );
}

export interface SliderIndicatorProps
  extends React.HTMLAttributes<HTMLDivElement> {
  children?: React.ReactNode;
}

function SliderIndicator({ className, ...props }: SliderIndicatorProps) {
  return (
    <SliderIndicatorPrimitive
      data-slot="slider-indicator"
      className={cn(
        "absolute inset-y-0 rounded-full bg-[var(--sat-accent-primary)]",
        className,
      )}
      {...props}
    />
  );
}

export interface SliderThumbProps
  extends React.HTMLAttributes<HTMLDivElement> {
  index?: number;
  children?: React.ReactNode;
}

function SliderThumb({ className, index, ...props }: SliderThumbProps) {
  return (
    <SliderThumbPrimitive
      data-slot="slider-thumb"
      index={index}
      className={cn(
        "block h-4 w-4 rounded-full border border-[var(--sat-layout-border)] bg-white shadow-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--sat-accent-primary)] has-[:focus-visible]:outline-hidden",
        className,
      )}
      {...props}
    />
  );
}

/** Compound namespace — mirrors `Slider.Root` … usage at a glance. */
const Slider = {
  Root: SliderRoot,
  Control: SliderControl,
  Track: SliderTrack,
  Indicator: SliderIndicator,
  Thumb: SliderThumb,
};

export {
  Slider,
  SliderRoot,
  SliderControl,
  SliderTrack,
  SliderIndicator,
  SliderThumb,
};
