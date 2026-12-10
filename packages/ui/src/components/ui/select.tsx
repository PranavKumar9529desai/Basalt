import {
  Select as SelectPrimitive,
  SelectContent as SelectContentPrimitive,
  SelectItem as SelectItemPrimitive,
  SelectItemIndicator as SelectItemIndicatorPrimitive,
  SelectItemText as SelectItemTextPrimitive,
  SelectTrigger as SelectTriggerPrimitive,
  SelectValue as SelectValuePrimitive,
  type ListData,
} from "@ui-sdk/react/select";
import { cn } from "@workspace/ui/lib/utils";
import type * as React from "react";
import {
  resolveSelectPlacement,
  type PopupAlign,
  type PopupAnchor,
  type PopupSide,
} from "./popup-placement";

/** One select choice as callers describe it; the adapter converts per item. */
export interface SelectItemData {
  value: string;
  label: string;
}

/** Select adapter over the UI SDK select parts, --sat tokens baked in. */
export interface SelectProps {
  value?: string | null;
  defaultValue?: string | null;
  onValueChange?: (value: string) => void;
  placeholder?: string;
  items?: readonly SelectItemData[];
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  onHighlight?: (value: string | null) => void;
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
          ? (next) => {
              if (next !== null) onValueChange(next);
            }
          : undefined
      }
      onOpenChange={onOpenChange ? (next) => onOpenChange(next) : undefined}
      onHighlight={onHighlight ? (next) => onHighlight(next) : undefined}
      {...props}
    />
  );
}

const SELECT_TRIGGER_CLASS =
  "flex h-[30px] min-w-0 cursor-pointer items-center justify-between gap-2 rounded-[5px] border-0 bg-[var(--sat-surface-3)] px-2 sat-type-body text-[var(--sat-text-primary)] outline-hidden transition-colors hover:bg-[var(--sat-surface-4)] focus:ring-[length:var(--sat-focus-width)] focus:ring-[var(--sat-control-focus-ring)] data-[disabled]:pointer-events-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50";

export interface SelectTriggerProps
  extends Omit<
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    "value" | "defaultValue" | "onChange" | "onSelect"
  > {
  children?: React.ReactNode;
}

function SelectTrigger({
  className,
  children,
  ...props
}: SelectTriggerProps) {
  return (
    <SelectTriggerPrimitive
      data-slot="select-trigger"
      className={cn(SELECT_TRIGGER_CLASS, className)}
      {...props}
    >
      {children}
    </SelectTriggerPrimitive>
  );
}

export interface SelectValueProps
  extends Omit<React.HTMLAttributes<HTMLSpanElement>, "onSelect"> {
  children?: React.ReactNode;
}

function SelectValue({ children, ...props }: SelectValueProps) {
  return (
    <SelectValuePrimitive data-slot="select-value" {...props}>
      {children}
    </SelectValuePrimitive>
  );
}

const SELECT_CONTENT_CLASS =
  "max-h-[min(var(--available-height),calc(100vh-1.5rem))] min-w-[160px] max-w-[calc(100vw-1.5rem)] origin-(--transform-origin) overflow-x-hidden overflow-y-auto overscroll-contain rounded-md border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] p-1 shadow-2xl outline-hidden";

export interface SelectContentProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "onSelect"> {
  side?: PopupSide;
  align?: PopupAlign;
  sideOffset?: number;
  alignOffset?: number;
  collisionPadding?: number;
  anchor?: PopupAnchor;
  keepMounted?: boolean;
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
      className={cn(SELECT_CONTENT_CLASS, className)}
      {...props}
    >
      {children}
    </SelectContentPrimitive>
  );
}

const SELECT_ITEM_CLASS =
  "flex cursor-pointer items-center justify-between gap-2 rounded-xs px-2 py-1.5 sat-type-compact text-[var(--sat-text-secondary)] outline-hidden select-none data-[highlighted]:bg-[var(--sat-surface-3)] data-[highlighted]:text-[var(--sat-text-primary)] data-[selected]:text-[var(--sat-accent-primary)] data-[disabled]:pointer-events-none data-[disabled]:opacity-50";

export interface SelectItemProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "onSelect"> {
  value: string;
  label?: string;
  disabled?: boolean;
  index?: number;
  children?: React.ReactNode;
}

function SelectItem({ className, ...props }: SelectItemProps) {
  return (
    <SelectItemPrimitive
      data-slot="select-item"
      className={cn(SELECT_ITEM_CLASS, className)}
      {...props}
    />
  );
}

export interface SelectItemTextProps
  extends Omit<React.HTMLAttributes<HTMLSpanElement>, "onSelect"> {
  children?: React.ReactNode;
}

function SelectItemText({ children, ...props }: SelectItemTextProps) {
  return (
    <SelectItemTextPrimitive data-slot="select-item-text" {...props}>
      {children}
    </SelectItemTextPrimitive>
  );
}

export interface SelectItemIndicatorProps
  extends Omit<React.HTMLAttributes<HTMLSpanElement>, "onSelect"> {
  keepMounted?: boolean;
  children?: React.ReactNode;
}

function SelectItemIndicator({
  className,
  children,
  ...props
}: SelectItemIndicatorProps) {
  return (
    <SelectItemIndicatorPrimitive
      data-slot="select-item-indicator"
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
};
