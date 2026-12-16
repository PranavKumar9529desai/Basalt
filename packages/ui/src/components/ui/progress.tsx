import {
  Progress as ProgressPrimitive,
  ProgressIndicator as ProgressIndicatorPrimitive,
  ProgressLabel as ProgressLabelPrimitive,
  ProgressTrack as ProgressTrackPrimitive,
  ProgressValue as ProgressValuePrimitive,
  type ProgressState,
  type ProgressValueState,
} from "@ui-sdk/react/progress";
import { cn } from "@workspace/ui/lib/utils";
import type * as React from "react";
import type { PartRender } from "./popup-placement";

export type ProgressStateProps = ProgressState;
export type ProgressValueStateProps = ProgressValueState;

const PROGRESS_ROOT_CLASS = "flex flex-col gap-1";
const PROGRESS_LABEL_CLASS =
  "sat-type-compact font-medium text-[var(--sat-text-secondary)]";
const PROGRESS_VALUE_CLASS =
  "sat-type-compact text-[var(--sat-text-muted)] tabular-nums";
const PROGRESS_TRACK_CLASS =
  "h-1.5 w-full overflow-hidden rounded-full bg-[var(--sat-surface-3)]";
const PROGRESS_INDICATOR_CLASS =
  "h-full rounded-full bg-[var(--sat-accent-primary)] transition-[width] duration-150 ease-out motion-reduce:transition-none data-[indeterminate]:w-1/3 data-[indeterminate]:animate-pulse motion-reduce:animate-none";

export interface ProgressProps
  extends Omit<
    React.HTMLAttributes<HTMLDivElement>,
    "children" | "defaultValue" | "onChange"
  > {
  ref?: React.Ref<HTMLDivElement>;
  value?: number | null;
  min?: number;
  max?: number;
  format?: Intl.NumberFormatOptions;
  locale?: string;
  getValueLabel?: (
    value: number | null,
    details: {
      formatted: string;
      percent: number | null;
      min: number;
      max: number;
    },
  ) => string;
  /** Visible caption above the bar (convenience mode only). */
  label?: React.ReactNode;
  /** Show the formatted value next to the label (convenience mode only, default true). */
  showValue?: boolean;
  render?: PartRender<ProgressStateProps>;
  children?: React.ReactNode;
}

/**
 * Labelled progress bar over the vendor gauge primitive.
 *
 * With no children the root renders the convenience parts (label, value,
 * track, indicator). Compound mode renders the children verbatim, so the
 * caller names the bar with aria-label or includes a ProgressLabel.
 */
function Progress({
  className,
  label,
  showValue = true,
  render,
  children,
  ...props
}: ProgressProps) {
  return (
    <ProgressPrimitive
      render={render}
      className={cn(PROGRESS_ROOT_CLASS, className)}
      {...props}
    >
      {children ?? (
        <>
          {label ? (
            <ProgressLabelPrimitive className={PROGRESS_LABEL_CLASS}>
              {label}
            </ProgressLabelPrimitive>
          ) : null}
          {showValue ? (
            <ProgressValuePrimitive className={PROGRESS_VALUE_CLASS} />
          ) : null}
          <ProgressTrackPrimitive className={PROGRESS_TRACK_CLASS}>
            <ProgressIndicatorPrimitive className={PROGRESS_INDICATOR_CLASS} />
          </ProgressTrackPrimitive>
        </>
      )}
    </ProgressPrimitive>
  );
}

export interface ProgressPartProps
  extends React.HTMLAttributes<HTMLSpanElement> {
  render?: PartRender<ProgressStateProps>;
}

function ProgressLabel({ className, render, ...props }: ProgressPartProps) {
  return (
    <ProgressLabelPrimitive
      render={render}
      className={cn(PROGRESS_LABEL_CLASS, className)}
      {...props}
    />
  );
}

function ProgressValue({
  className,
  render,
  ...props
}: ProgressPartProps & { children?: React.ReactNode }) {
  return (
    <ProgressValuePrimitive
      render={render}
      className={cn(PROGRESS_VALUE_CLASS, className)}
      {...props}
    />
  );
}

export interface ProgressTrackProps
  extends React.HTMLAttributes<HTMLDivElement> {
  render?: PartRender<ProgressStateProps>;
  children?: React.ReactNode;
}

function ProgressTrack({ className, render, ...props }: ProgressTrackProps) {
  return (
    <ProgressTrackPrimitive
      render={render}
      className={cn(PROGRESS_TRACK_CLASS, className)}
      {...props}
    />
  );
}

export interface ProgressIndicatorProps
  extends React.HTMLAttributes<HTMLDivElement> {
  render?: PartRender<ProgressStateProps>;
}

function ProgressIndicator({
  className,
  render,
  ...props
}: ProgressIndicatorProps) {
  return (
    <ProgressIndicatorPrimitive
      render={render}
      className={cn(PROGRESS_INDICATOR_CLASS, className)}
      {...props}
    />
  );
}

export { Progress, ProgressIndicator, ProgressLabel, ProgressTrack, ProgressValue };
