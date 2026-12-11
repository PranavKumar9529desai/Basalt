import {
  Accordion as AccordionPrimitive,
  AccordionHeader as AccordionHeaderPrimitive,
  AccordionItem as AccordionItemPrimitive,
  AccordionPanel as AccordionPanelPrimitive,
  AccordionTrigger as AccordionTriggerPrimitive,
  createAccordionController,
  type AccordionController,
  type AccordionValueChangeReason,
} from "@ui-sdk/react/accordion";
import { cn } from "@workspace/ui/lib/utils";
import type * as React from "react";
import type { ChangeDetails, PartRender } from "./popup-placement";

export type { AccordionValueChangeReason };

export interface AccordionStateProps {
  value: string[];
  disabled: boolean;
  multiple: boolean;
}

export interface AccordionItemStateProps {
  open: boolean;
  disabled: boolean;
  index: number;
}

export interface AccordionRootProps
  extends Omit<
    React.HTMLAttributes<HTMLDivElement>,
    "defaultValue" | "onChange"
  > {
  value?: string[];
  defaultValue?: string[];
  onValueChange?: (
    value: string[],
    details: ChangeDetails<AccordionValueChangeReason>,
  ) => void;
  controller?: AccordionController;
  // Multi-open is the previous wrapper's behavior; pass multiple={false} for single-open.
  multiple?: boolean;
  collapsible?: boolean;
  disabled?: boolean;
  keepMounted?: boolean;
  render?: PartRender<AccordionStateProps>;
  children?: React.ReactNode;
}

function AccordionRoot({
  className,
  value,
  defaultValue,
  onValueChange,
  controller,
  render,
  multiple = true,
  collapsible,
  disabled,
  keepMounted,
  children,
  ...props
}: AccordionRootProps) {
  return (
    <AccordionPrimitive
      className={cn("flex flex-col gap-0", className)}
      value={value}
      defaultValue={defaultValue}
      onValueChange={
        onValueChange
          ? (next, details) => onValueChange(next, details)
          : undefined
      }
      controller={controller}
      render={render}
      multiple={multiple}
      collapsible={collapsible}
      disabled={disabled}
      keepMounted={keepMounted}
      {...props}
    >
      {children}
    </AccordionPrimitive>
  );
}

export interface AccordionItemProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "onChange"> {
  value?: string;
  disabled?: boolean;
  render?: PartRender<AccordionItemStateProps>;
  children?: React.ReactNode;
}

function AccordionItem({
  className,
  value,
  disabled,
  render,
  children,
  ...props
}: AccordionItemProps) {
  return (
    <AccordionItemPrimitive
      className={cn(
        "border-b border-[var(--sat-layout-border)] last:border-b-0",
        className,
      )}
      value={value}
      disabled={disabled}
      render={render}
      {...props}
    >
      {children}
    </AccordionItemPrimitive>
  );
}

export interface AccordionHeaderProps
  extends React.HTMLAttributes<HTMLHeadingElement> {
  render?: PartRender<AccordionItemStateProps>;
  children?: React.ReactNode;
}

function AccordionHeader({
  className,
  render,
  ...props
}: AccordionHeaderProps) {
  return (
    <AccordionHeaderPrimitive
      className={cn("flex", className)}
      render={render}
      {...props}
    />
  );
}

export interface AccordionTriggerProps
  extends Omit<
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    "onChange" | "value"
  > {
  render?: PartRender<AccordionItemStateProps>;
  children?: React.ReactNode;
}

function AccordionTrigger({
  className,
  children,
  render,
  ...props
}: AccordionTriggerProps) {
  return (
    <AccordionTriggerPrimitive
      render={render}
      className={cn(
        "flex flex-1 items-center justify-between gap-2 px-3 py-2.5 sat-type-compact font-medium",
        "text-[var(--sat-text-secondary)] hover:text-[var(--sat-text-primary)]",
        "transition-colors outline-none cursor-pointer",
        "focus-visible:ring-2 focus-visible:ring-[var(--sat-accent-primary)]",
        "data-[open]:text-[var(--sat-text-primary)]",
        "[&>svg]:size-3 [&>svg]:transition-transform data-[open]:[&>svg]:rotate-180",
        className,
      )}
      {...props}
    >
      {children}
      <svg
        width="12"
        height="12"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="m6 9 6 6 6-6" />
      </svg>
    </AccordionTriggerPrimitive>
  );
}

export interface AccordionPanelProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "onChange"> {
  keepMounted?: boolean;
  render?: PartRender<AccordionItemStateProps>;
  children?: React.ReactNode;
}

function AccordionPanel({
  className,
  keepMounted,
  render,
  ...props
}: AccordionPanelProps) {
  return (
    <AccordionPanelPrimitive
      className={cn("overflow-hidden px-3 pt-1 pb-3", className)}
      keepMounted={keepMounted}
      render={render}
      {...props}
    />
  );
}

export {
  AccordionRoot,
  AccordionItem,
  AccordionHeader,
  AccordionTrigger,
  AccordionPanel,
  createAccordionController,
};
