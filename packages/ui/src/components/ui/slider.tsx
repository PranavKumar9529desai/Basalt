import {
  Slider as SliderPrimitive,
  SliderControl as SliderControlPrimitive,
  SliderIndicator as SliderIndicatorPrimitive,
  SliderThumb as SliderThumbPrimitive,
  SliderTrack as SliderTrackPrimitive,
  createSliderController,
  type SliderController,
  type SliderValueChangeReason,
} from "@ui-sdk/react/slider";
import { cn } from "@workspace/ui/lib/utils";
import type * as React from "react";
import type {
  ChangeDetails,
  ChangeSource,
  PartRender,
} from "./popup-placement";

export type { SliderValueChangeReason };

/** Vendor slider change details: the shared details plus the thumb that moved. */
export interface SliderValueChangeDetails
  extends ChangeDetails<SliderValueChangeReason> {
  thumb: number | null;
}

/** Vendor commit details (no cancel): why the interaction ended, and which thumb moved. */
export interface SliderValueCommitDetails {
  reason: SliderValueChangeReason;
  event?: Event;
  source?: ChangeSource;
  thumb: number | null;
}

export interface SliderStateProps {
  value: number | number[];
  disabled: boolean;
  readOnly: boolean;
  required: boolean;
  dragging: boolean;
  orientation: "horizontal" | "vertical";
}

export interface SliderThumbStateProps
  extends Omit<SliderStateProps, "value"> {
  index: number;
  thumbValue: number;
  percent: number;
}

// The seam is array-native: one thumb is a one-element array. UI SDK keeps
// the scalar shape for a single thumb, so the adapter converts at the seam.
export interface SliderRootProps
  extends Omit<
    React.HTMLAttributes<HTMLDivElement>,
    "defaultValue" | "onChange"
  > {
  value?: number[];
  defaultValue?: number[];
  onValueChange?: (value: number[], details: SliderValueChangeDetails) => void;
  onValueCommit?: (value: number[], details: SliderValueCommitDetails) => void;
  controller?: SliderController;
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
  render?: PartRender<SliderStateProps>;
  /** Accessible name for the auto-rendered thumb (convenience form only). */
  thumbLabel?: string;
  /** Ids that label the auto-rendered thumb (convenience form only). */
  thumbLabelledBy?: string;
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
  onValueCommit,
  controller,
  render,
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
  thumbLabel,
  thumbLabelledBy,
  children,
  ...props
}: SliderRootProps) {
  return (
    <SliderPrimitive
      data-slot="slider"
      controller={controller}
      render={render}
      className={cn(
        "relative flex w-full touch-none select-none items-center",
        className,
      )}
      value={toVendorValue(value)}
      defaultValue={toVendorValue(defaultValue)}
      onValueChange={
        onValueChange
          ? (next, details) => onValueChange(toArrayValue(next), details)
          : undefined
      }
      onValueCommit={
        onValueCommit
          ? (next, details) => onValueCommit(toArrayValue(next), details)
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
      {children ?? (
        <SliderControl>
          <SliderTrack>
            <SliderIndicator />
            <SliderThumb
              aria-label={thumbLabel}
              aria-labelledby={thumbLabelledBy}
            />
          </SliderTrack>
        </SliderControl>
      )}
    </SliderPrimitive>
  );
}

export interface SliderControlProps
  extends React.HTMLAttributes<HTMLDivElement> {
  render?: PartRender<SliderStateProps>;
  children?: React.ReactNode;
}

function SliderControl({ className, render, ...props }: SliderControlProps) {
  return (
    <SliderControlPrimitive
      data-slot="slider-control"
      render={render}
      className={cn("relative flex h-5 w-full items-center", className)}
      {...props}
    />
  );
}

export interface SliderTrackProps
  extends React.HTMLAttributes<HTMLDivElement> {
  render?: PartRender<SliderStateProps>;
  children?: React.ReactNode;
}

function SliderTrack({ className, render, ...props }: SliderTrackProps) {
  return (
    <SliderTrackPrimitive
      data-slot="slider-track"
      render={render}
      className={cn(
        "relative h-1 w-full rounded-full bg-[var(--sat-surface-3)]",
        className,
      )}
      {...props}
    />
  );
}

export interface SliderIndicatorProps
  extends React.HTMLAttributes<HTMLDivElement> {
  render?: PartRender<SliderStateProps>;
  children?: React.ReactNode;
}

function SliderIndicator({
  className,
  render,
  ...props
}: SliderIndicatorProps) {
  return (
    <SliderIndicatorPrimitive
      data-slot="slider-indicator"
      render={render}
      className={cn(
        "absolute inset-y-0 rounded-full bg-[var(--sat-accent-fill)]",
        className,
      )}
      {...props}
    />
  );
}

export interface SliderThumbProps
  extends React.HTMLAttributes<HTMLDivElement> {
  index?: number;
  render?: PartRender<SliderThumbStateProps>;
  children?: React.ReactNode;
}

function SliderThumb({ className, index, render, ...props }: SliderThumbProps) {
  return (
    <SliderThumbPrimitive
      data-slot="slider-thumb"
      index={index}
      render={render}
      className={cn(
        "block h-3.5 w-3.5 rounded-full border border-[var(--sat-layout-border)] bg-[var(--sat-control-thumb-bg)] shadow-[var(--sat-shadow-md)] transition-transform hover:scale-110 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--sat-accent-primary)] has-[:focus-visible]:outline-hidden",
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

export { Slider, createSliderController };
