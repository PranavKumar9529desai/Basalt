import {
  Select as SelectPrimitive,
  SelectClear as SelectClearPrimitive,
  SelectContent as SelectContentPrimitive,
  SelectGroup as SelectGroupPrimitive,
  SelectGroupLabel as SelectGroupLabelPrimitive,
  SelectItem as SelectItemPrimitive,
  SelectItemIndicator as SelectItemIndicatorPrimitive,
  SelectItemText as SelectItemTextPrimitive,
  SelectLabel as SelectLabelPrimitive,
  SelectSeparator as SelectSeparatorPrimitive,
  SelectTrigger as SelectTriggerPrimitive,
  SelectValue as SelectValuePrimitive,
  createSelectController,
  type ListData,
  type ListHighlightDetails,
  type SelectController,
  type SelectOpenChangeReason,
  type SelectValueChangeReason,
} from "@ui-sdk/react/select";
import { Icon } from "@workspace/ui/components/icons";
import { cn } from "@workspace/ui/lib/utils";
import type * as React from "react";
import { InputClearGlyph } from "./input-clear-button";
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
  keywords?: string[];
  disabled?: boolean;
}

/** Select adapter over the UI SDK select parts, --sat tokens baked in. */
export interface SelectProps {
  value?: string | null;
  defaultValue?: string | null;
  onValueChange?: (
    value: string | null,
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
  return items?.map((item) => ({
    value: item.value,
    label: item.label,
    keywords: item.keywords,
    disabled: item.disabled,
  }));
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
          ? (next, details) => onValueChange(next, details)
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
  "flex min-w-0 cursor-pointer items-center justify-between gap-2 rounded-[6px] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] text-[var(--sat-text-primary)] outline-hidden transition-colors hover:bg-[color-mix(in_oklch,var(--sat-text-primary)_5%,var(--sat-surface-1))] focus:ring-[length:var(--sat-focus-width)] focus:ring-[var(--sat-control-focus-ring)] data-[disabled]:pointer-events-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50";

const SELECT_TRIGGER_SIZE_CLASS = {
  default: "h-[30px] px-2 sat-type-body",
  sm: "h-7 px-2 sat-type-compact",
} as const;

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
  /** Render the built-in chevron-down; default true. Turn off for a custom icon. */
  chevron?: boolean;
  size?: "default" | "sm";
  render?: PartRender<SelectTriggerStateProps>;
  children?: React.ReactNode;
}

function SelectTrigger({
  className,
  children,
  render,
  chevron = true,
  size = "default",
  ...props
}: SelectTriggerProps) {
  return (
    <SelectTriggerPrimitive
      data-slot="select-trigger"
      render={render}
      className={cn(
        SELECT_TRIGGER_CLASS,
        SELECT_TRIGGER_SIZE_CLASS[size],
        className,
      )}
      {...props}
    >
      {children}
      {chevron ? (
        <Icon
          name="chevron-down"
          size={12}
          className="shrink-0 text-[var(--sat-text-muted)]"
        />
      ) : null}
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


export interface SelectGroupProps extends React.HTMLAttributes<HTMLDivElement> {
  children?: React.ReactNode;
}

function SelectGroup({ className, ...props }: SelectGroupProps) {
  return (
    <SelectGroupPrimitive
      data-slot="select-group"
      className={cn("py-1", className)}
      {...props}
    />
  );
}

export interface SelectGroupLabelProps
  extends React.HTMLAttributes<HTMLDivElement> {
  children?: React.ReactNode;
}

function SelectGroupLabel({ className, ...props }: SelectGroupLabelProps) {
  return (
    <SelectGroupLabelPrimitive
      data-slot="select-group-label"
      className={cn(
        "px-2 py-1 sat-type-label text-[var(--sat-text-muted)]",
        className,
      )}
      {...props}
    />
  );
}

export interface SelectLabelProps extends React.HTMLAttributes<HTMLDivElement> {
  children?: React.ReactNode;
}

function SelectLabel({ className, ...props }: SelectLabelProps) {
  return (
    <SelectLabelPrimitive
      data-slot="select-label"
      className={cn(
        "px-2 py-1 sat-type-label font-medium text-[var(--sat-text-muted)]",
        className,
      )}
      {...props}
    />
  );
}

export interface SelectSeparatorProps
  extends React.HTMLAttributes<HTMLDivElement> {
  children?: React.ReactNode;
}

function SelectSeparator({ className, ...props }: SelectSeparatorProps) {
  return (
    <SelectSeparatorPrimitive
      data-slot="select-separator"
      className={cn("-mx-1 my-1 h-px bg-[var(--sat-layout-border)]", className)}
      {...props}
    />
  );
}

export interface SelectClearStateProps {
  disabled: boolean;
}

export interface SelectClearProps
  extends Omit<
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    "children" | "aria-label"
  > {
  /** Accessible action name; required because the default child is a glyph. */
  "aria-label": string;
  keepMounted?: boolean;
  render?: PartRender<SelectClearStateProps>;
  children?: React.ReactNode;
}

function SelectClear({
  className,
  children,
  render,
  ...props
}: SelectClearProps) {
  return (
    <SelectClearPrimitive
      data-slot="select-clear"
      render={render}
      className={cn(
        "grid size-6 place-items-center rounded-full text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)] focus-visible:ring-[length:var(--sat-focus-width)] focus-visible:ring-[var(--sat-control-focus-ring)]",
        className,
      )}
      {...props}
    >
      {children ?? <InputClearGlyph />}
    </SelectClearPrimitive>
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
  "flex cursor-pointer items-center justify-between gap-2 rounded-[6px] px-2 py-1.5 sat-type-compact text-[var(--sat-text-secondary)] outline-hidden select-none data-[highlighted]:bg-[color-mix(in_oklch,var(--sat-text-primary)_7%,transparent)] data-[highlighted]:text-[var(--sat-text-primary)] data-[selected]:text-[var(--sat-accent-primary)] data-[disabled]:pointer-events-none data-[disabled]:opacity-50";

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

function SelectItemText({ className, children, render, ...props }: SelectItemTextProps) {
  return (
    <SelectItemTextPrimitive
      data-slot="select-item-text"
      render={render}
      className={cn("min-w-0 flex-1 truncate", className)}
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
  SelectClear,
  SelectContent,
  SelectGroup,
  SelectGroupLabel,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
  createSelectController,
};
