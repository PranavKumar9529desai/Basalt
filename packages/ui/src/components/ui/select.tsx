import {
  Select as SelectPrimitive,
  SelectContent as SelectContentPrimitive,
  SelectItem as SelectItemPrimitive,
  SelectItemIndicator as SelectItemIndicatorPrimitive,
  SelectItemText as SelectItemTextPrimitive,
  SelectTrigger as SelectTriggerPrimitive,
  SelectValue as SelectValuePrimitive,
  createSelectController,
  type ListData,
  type ListHighlightDetails,
  type SelectController,
  type SelectOpenChangeReason,
  type SelectValueChangeReason,
} from "@ui-sdk/react/select";
import { cn } from "@workspace/ui/lib/utils";
import type * as React from "react";
import {
  resolveSelectPlacement,
  selectContentClassName,
  type ChangeDetails,
  type PartRender,
  type PopupAlign,
  type PopupAnchor,
  type PopupSide,
} from "./popup-placement";

export type {
  ListHighlightDetails,
  SelectOpenChangeReason,
  SelectValueChangeReason,
};

/** One select choice as callers describe it; the adapter converts per item. */
export interface SelectItemData {
  value: string;
  label: string;
}

/** Select adapter over the UI SDK select parts, --sat tokens baked in. */
export interface SelectProps {
  value?: string | null;
  defaultValue?: string | null;
  onValueChange?: (
    value: string,
    details: ChangeDetails<SelectValueChangeReason>,
  ) => void;
  controller?: SelectController;
  placeholder?: string;
  items?: readonly SelectItemData[];
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (
    open: boolean,
    details: ChangeDetails<SelectOpenChangeReason>,
  ) => void;
  onHighlight?: (value: string | null, details: ListHighlightDetails) => void;
  disabled?: boolean;
  readOnly?: boolean;
  children?: React.ReactNode;
}

function toVendorItems(
  items: readonly SelectItemData[] | undefined,
): ListData<string> | undefined {
  return items?.map((item) => ({ value: item.value, label: item.label }));
}

function Select({
  onValueChange,
  onOpenChange,
  onHighlight,
  items,
  ...props
}: SelectProps) {
  return (
    <SelectPrimitive<string>
      items={toVendorItems(items)}
      onValueChange={
        onValueChange
          ? (next, details) => {
              if (next !== null) onValueChange(next, details);
            }
          : undefined
      }
      onOpenChange={
        onOpenChange
          ? (next, details) => onOpenChange(next, details)
          : undefined
      }
      onHighlight={
        onHighlight
          ? (next, details) => onHighlight(next, details)
          : undefined
      }
      {...props}
    />
  );
}

const SELECT_TRIGGER_CLASS =
  "flex h-[30px] min-w-0 cursor-pointer items-center justify-between gap-2 rounded-[5px] border-0 bg-[var(--sat-surface-3)] px-2 sat-type-body text-[var(--sat-text-primary)] outline-hidden transition-colors hover:bg-[var(--sat-surface-4)] focus:ring-[length:var(--sat-focus-width)] focus:ring-[var(--sat-control-focus-ring)] data-[disabled]:pointer-events-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50";

export interface SelectTriggerStateProps {
  open: boolean;
  disabled: boolean;
  readOnly: boolean;
  required: boolean;
  placeholder: boolean;
}

export interface SelectTriggerProps
  extends Omit<
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    "value" | "defaultValue" | "onChange" | "onSelect"
  > {
  render?: PartRender<SelectTriggerStateProps>;
  children?: React.ReactNode;
}

function SelectTrigger({
  className,
  children,
  render,
  ...props
}: SelectTriggerProps) {
  return (
    <SelectTriggerPrimitive
      data-slot="select-trigger"
      render={render}
      className={cn(SELECT_TRIGGER_CLASS, className)}
      {...props}
    >
      {children}
    </SelectTriggerPrimitive>
  );
}

export interface SelectValueStateProps {
  value: unknown;
  label: string;
  labels: string[];
  placeholder: boolean;
}

export interface SelectValueProps
  extends Omit<React.HTMLAttributes<HTMLSpanElement>, "onSelect"> {
  render?: PartRender<SelectValueStateProps>;
  children?: React.ReactNode;
}

function SelectValue({ children, render, ...props }: SelectValueProps) {
  return (
    <SelectValuePrimitive data-slot="select-value" render={render} {...props}>
      {children}
    </SelectValuePrimitive>
  );
}

export interface SelectContentStateProps {
  open: boolean;
  presentation: "popover" | "sheet";
}

export interface SelectContentProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "onSelect"> {
  side?: PopupSide;
  align?: PopupAlign;
  sideOffset?: number;
  alignOffset?: number;
  collisionPadding?: number;
  anchor?: PopupAnchor;
  keepMounted?: boolean;
  render?: PartRender<SelectContentStateProps>;
  children?: React.ReactNode;
}

function SelectContent({
  className,
  side,
  align,
  sideOffset,
  alignOffset,
  collisionPadding,
  anchor,
  keepMounted,
  render,
  children,
  ...props
}: SelectContentProps) {
  const placement = resolveSelectPlacement({
    side,
    align,
    sideOffset,
    alignOffset,
    collisionPadding,
  });
  return (
    <SelectContentPrimitive
      data-slot="select-content"
      side={placement.side}
      align={placement.align}
      sideOffset={placement.sideOffset}
      alignOffset={placement.alignOffset}
      collisionPadding={placement.collisionPadding}
      anchor={anchor}
      keepMounted={keepMounted}
      render={render}
      className={cn(selectContentClassName(), className)}
      {...props}
    >
      {children}
    </SelectContentPrimitive>
  );
}

const SELECT_ITEM_CLASS =
  "flex cursor-pointer items-center justify-between gap-2 rounded-xs px-2 py-1.5 sat-type-compact text-[var(--sat-text-secondary)] outline-hidden select-none data-[highlighted]:bg-[var(--sat-surface-3)] data-[highlighted]:text-[var(--sat-text-primary)] data-[selected]:text-[var(--sat-accent-primary)] data-[disabled]:pointer-events-none data-[disabled]:opacity-50";

export interface SelectItemStateProps {
  highlighted: boolean;
  selected: boolean;
  disabled: boolean;
}

export interface SelectItemProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "onSelect"> {
  value: string;
  label?: string;
  disabled?: boolean;
  index?: number;
  render?: PartRender<SelectItemStateProps>;
  children?: React.ReactNode;
}

function SelectItem({ className, render, ...props }: SelectItemProps) {
  return (
    <SelectItemPrimitive
      data-slot="select-item"
      render={render}
      className={cn(SELECT_ITEM_CLASS, className)}
      {...props}
    />
  );
}

export interface SelectItemTextStateProps {
  matched: boolean;
}

export interface SelectItemTextProps
  extends Omit<React.HTMLAttributes<HTMLSpanElement>, "onSelect"> {
  render?: PartRender<SelectItemTextStateProps>;
  children?: React.ReactNode;
}

function SelectItemText({ children, render, ...props }: SelectItemTextProps) {
  return (
    <SelectItemTextPrimitive
      data-slot="select-item-text"
      render={render}
      {...props}
    >
      {children}
    </SelectItemTextPrimitive>
  );
}

export interface SelectItemIndicatorStateProps {
  selected: boolean;
}

export interface SelectItemIndicatorProps
  extends Omit<React.HTMLAttributes<HTMLSpanElement>, "onSelect"> {
  keepMounted?: boolean;
  render?: PartRender<SelectItemIndicatorStateProps>;
  children?: React.ReactNode;
}

function SelectItemIndicator({
  className,
  children,
  render,
  ...props
}: SelectItemIndicatorProps) {
  return (
    <SelectItemIndicatorPrimitive
      data-slot="select-item-indicator"
      render={render}
      className={cn("shrink-0", className)}
      {...props}
    >
      {children}
    </SelectItemIndicatorPrimitive>
  );
}

export {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectTrigger,
  SelectValue,
  createSelectController,
};
