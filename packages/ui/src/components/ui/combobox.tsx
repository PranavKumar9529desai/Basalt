import {
  Combobox as ComboboxPrimitive,
  ComboboxChip as ComboboxChipPrimitive,
  ComboboxChipRemove as ComboboxChipRemovePrimitive,
  ComboboxChips as ComboboxChipsPrimitive,
  ComboboxContent as ComboboxContentPrimitive,
  ComboboxCreate as ComboboxCreatePrimitive,
  ComboboxEmpty as ComboboxEmptyPrimitive,
  ComboboxInput as ComboboxInputPrimitive,
  ComboboxItem as ComboboxItemPrimitive,
  ComboboxItemIndicator as ComboboxItemIndicatorPrimitive,
  ComboboxItemText as ComboboxItemTextPrimitive,
  ComboboxList as ComboboxListPrimitive,
  ComboboxTrigger as ComboboxTriggerPrimitive,
  ComboboxValue as ComboboxValuePrimitive,
  type ComboboxCreateState,
  type ComboboxEmptyState,
  type ComboboxValueState,
  type ListData,
} from "@ui-sdk/react/combobox";
import { cn } from "@workspace/ui/lib/utils";
import type * as React from "react";
import {
  resolvePopupPlacement,
  type PopupAlign,
  type PopupAnchor,
  type PopupSide,
} from "./popup-placement";

export interface ComboboxItemData {
  value: string;
  label: string;
}

export interface ComboboxProps {
  value?: string | readonly string[] | null;
  defaultValue?: string | readonly string[] | null;
  multiple?: boolean;
  onValueChange?: (next: string | string[] | null) => void;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  query?: string;
  defaultQuery?: string;
  onQueryChange?: (query: string) => void;
  itemToLabel?: (value: string) => string;
  items?: readonly ComboboxItemData[];
  allowCustomValue?: boolean;
  autoHighlight?: "always" | "selected" | boolean;
  keepQuery?: boolean;
  onHighlight?: (value: string | null) => void;
  disabled?: boolean;
  readOnly?: boolean;
  children?: React.ReactNode;
}

function toVendorItems(
  items: readonly ComboboxItemData[] | undefined,
): ListData<string> | undefined {
  return items?.map((item) => ({ value: item.value, label: item.label }));
}

function Combobox({
  multiple,
  value,
  defaultValue,
  onValueChange,
  onOpenChange,
  onQueryChange,
  items,
  itemToLabel,
  onHighlight,
  children,
  ...rest
}: ComboboxProps) {
  const vendorItems = toVendorItems(items);
  if (multiple) {
    return (
      <ComboboxPrimitive<string, true>
        multiple
        value={value as string[] | undefined}
        defaultValue={defaultValue as string[] | undefined}
        items={vendorItems}
        itemToLabel={itemToLabel}
        onValueChange={onValueChange ? (next) => onValueChange(next) : undefined}
        onOpenChange={onOpenChange ? (nextOpen) => onOpenChange(nextOpen) : undefined}
        onQueryChange={onQueryChange ? (next) => onQueryChange(next) : undefined}
        onHighlight={onHighlight ? (next) => onHighlight(next) : undefined}
        {...rest}
      >
        {children}
      </ComboboxPrimitive>
    );
  }
  return (
    <ComboboxPrimitive<string>
      value={value as string | null | undefined}
      defaultValue={defaultValue as string | null | undefined}
      items={vendorItems}
      itemToLabel={itemToLabel}
      onValueChange={onValueChange ? (next) => onValueChange(next) : undefined}
      onOpenChange={onOpenChange ? (nextOpen) => onOpenChange(nextOpen) : undefined}
      onQueryChange={onQueryChange ? (next) => onQueryChange(next) : undefined}
        onHighlight={onHighlight ? (next) => onHighlight(next) : undefined}
      {...rest}
    >
      {children}
    </ComboboxPrimitive>
  );
}

const COMBOBOX_INPUT_CLASS =
  "h-[30px] min-w-0 flex-1 bg-transparent px-2 sat-type-compact text-[var(--sat-text-primary)] outline-hidden placeholder:text-[var(--sat-text-faint)] disabled:cursor-not-allowed disabled:opacity-50";

export interface ComboboxInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "defaultValue" | "children" | "readOnly" | "size"> {
  ref?: React.Ref<HTMLInputElement>;
}

function ComboboxInput({ className, ref, ...props }: ComboboxInputProps) {
  return (
    <ComboboxInputPrimitive
      data-slot="combobox-input"
      ref={ref}
      className={cn(COMBOBOX_INPUT_CLASS, className)}
      {...props}
    />
  );
}

export interface ComboboxTriggerProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "value" | "defaultValue" | "onChange" | "onSelect"> {}

function ComboboxTrigger({ className, ...props }: ComboboxTriggerProps) {
  return (
    <ComboboxTriggerPrimitive
      data-slot="combobox-trigger"
      className={cn(
        "inline-flex size-6 shrink-0 items-center justify-center rounded-[5px] text-[var(--sat-text-muted)] outline-hidden hover:text-[var(--sat-text-primary)] disabled:pointer-events-none disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

const COMBOBOX_CONTENT_CLASS =
  "max-h-[min(var(--available-height),calc(100vh-1.5rem))] min-w-[160px] max-w-[min(20rem,calc(100vw-1.5rem))] origin-(--transform-origin) overflow-x-hidden overflow-y-auto overscroll-contain rounded-md border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] p-1 shadow-2xl outline-hidden";

export interface ComboboxContentProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "children"> {
  side?: PopupSide;
  align?: PopupAlign;
  sideOffset?: number;
  alignOffset?: number;
  collisionPadding?: number;
  anchor?: PopupAnchor;
  keepMounted?: boolean;
  children?: React.ReactNode;
}

function ComboboxContent({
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
}: ComboboxContentProps) {
  const placement = resolvePopupPlacement({
    side,
    align: align ?? "start",
    sideOffset,
    alignOffset,
    collisionPadding,
  });
  return (
    <ComboboxContentPrimitive
      data-slot="combobox-content"
      side={placement.side}
      align={placement.align}
      sideOffset={placement.sideOffset}
      alignOffset={placement.alignOffset}
      collisionPadding={placement.collisionPadding}
      anchor={anchor}
      keepMounted={keepMounted}
      className={cn(COMBOBOX_CONTENT_CLASS, className)}
      {...props}
    >
      {children}
    </ComboboxContentPrimitive>
  );
}

export interface ComboboxListProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "children"> {
  children?: React.ReactNode;
}

function ComboboxList({ className, children, ...props }: ComboboxListProps) {
  return (
    <ComboboxListPrimitive
      data-slot="combobox-list"
      className={cn("flex flex-col", className)}
      {...props}
    >
      {children}
    </ComboboxListPrimitive>
  );
}

const COMBOBOX_ITEM_CLASS =
  "flex cursor-pointer items-center gap-2 rounded-xs px-2 py-1.5 sat-type-compact text-[var(--sat-text-secondary)] outline-hidden select-none data-[highlighted]:bg-[var(--sat-surface-3)] data-[highlighted]:text-[var(--sat-text-primary)] data-[selected]:text-[var(--sat-accent-primary)] data-[disabled]:pointer-events-none data-[disabled]:opacity-50";

export interface ComboboxItemProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "onSelect"> {
  value: string;
  label?: string;
  disabled?: boolean;
  children?: React.ReactNode;
}

function ComboboxItem({ className, ...props }: ComboboxItemProps) {
  return (
    <ComboboxItemPrimitive
      data-slot="combobox-item"
      className={cn(COMBOBOX_ITEM_CLASS, className)}
      {...props}
    />
  );
}

export interface ComboboxItemTextProps
  extends Omit<React.HTMLAttributes<HTMLSpanElement>, "onSelect"> {
  children?: React.ReactNode;
}

function ComboboxItemText({ className, children, ...props }: ComboboxItemTextProps) {
  return (
    <ComboboxItemTextPrimitive
      data-slot="combobox-item-text"
      className={cn("min-w-0 flex-1 truncate", className)}
      {...props}
    >
      {children}
    </ComboboxItemTextPrimitive>
  );
}

export interface ComboboxItemIndicatorProps
  extends Omit<React.HTMLAttributes<HTMLSpanElement>, "onSelect"> {
  keepMounted?: boolean;
  children?: React.ReactNode;
}

function ComboboxItemIndicator({ className, children, ...props }: ComboboxItemIndicatorProps) {
  return (
    <ComboboxItemIndicatorPrimitive
      data-slot="combobox-item-indicator"
      className={cn("ml-auto grid size-4 shrink-0 place-items-center", className)}
      {...props}
    >
      {children}
    </ComboboxItemIndicatorPrimitive>
  );
}

export interface ComboboxEmptyProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "children"> {
  children?: React.ReactNode | ((state: ComboboxEmptyState) => React.ReactNode);
}

function ComboboxEmpty({ className, children, ...props }: ComboboxEmptyProps) {
  return (
    <ComboboxEmptyPrimitive
      data-slot="combobox-empty"
      className={cn("px-2 py-3 text-center sat-type-compact text-[var(--sat-text-muted)] [overflow-wrap:anywhere]", className)}
      {...props}
    >
      {children as React.ReactNode}
    </ComboboxEmptyPrimitive>
  );
}

export interface ComboboxCreateProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "children" | "onSelect"> {
  onCreate: (query: string) => Promise<void> | void;
  minLength?: number;
  children?: React.ReactNode | ((state: ComboboxCreateState) => React.ReactNode);
}

function ComboboxCreate({ className, onCreate, minLength, children, ...props }: ComboboxCreateProps) {
  return (
    <ComboboxCreatePrimitive
      data-slot="combobox-create"
      onCreate={onCreate}
      minLength={minLength}
      className={cn(COMBOBOX_ITEM_CLASS, "text-[var(--sat-accent-primary)]", className)}
      {...props}
    >
      {children as React.ReactNode}
    </ComboboxCreatePrimitive>
  );
}

export interface ComboboxChipsProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "children"> {
  children?: React.ReactNode;
}

function ComboboxChips({ className, children, ...props }: ComboboxChipsProps) {
  return (
    <ComboboxChipsPrimitive
      data-slot="combobox-chips"
      className={cn("flex min-w-0 flex-1 flex-wrap items-center gap-1", className)}
      {...props}
    >
      {children}
    </ComboboxChipsPrimitive>
  );
}

export interface ComboboxValueProps {
  maxLabels?: number;
  children?: React.ReactNode | ((state: ComboboxValueState) => React.ReactNode);
}

function ComboboxValue({ maxLabels, children }: ComboboxValueProps) {
  return (
    <ComboboxValuePrimitive maxLabels={maxLabels}>
      {children as React.ReactNode}
    </ComboboxValuePrimitive>
  );
}

export interface ComboboxChipProps
  extends Omit<React.HTMLAttributes<HTMLSpanElement>, "children"> {
  value: string;
  children?: React.ReactNode;
}

function ComboboxChip({ className, children, ...props }: ComboboxChipProps) {
  return (
    <ComboboxChipPrimitive
      data-slot="combobox-chip"
      className={cn("inline-flex items-center gap-1 rounded-full bg-[var(--sat-surface-3)] px-1.5 py-0 sat-type-micro text-[var(--sat-text-primary)]", className)}
      {...props}
    >
      {children}
    </ComboboxChipPrimitive>
  );
}

export interface ComboboxChipRemoveProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "onSelect"> {}

function ComboboxChipRemove({ className, ...props }: ComboboxChipRemoveProps) {
  return (
    <ComboboxChipRemovePrimitive
      data-slot="combobox-chip-remove"
      className={cn("inline-flex size-3.5 shrink-0 items-center justify-center rounded-full text-[var(--sat-text-muted)] outline-hidden hover:text-[var(--sat-text-primary)] [&_svg]:size-3", className)}
      {...props}
    />
  );
}

export {
  Combobox,
  ComboboxChip,
  ComboboxChipRemove,
  ComboboxChips,
  ComboboxContent,
  ComboboxCreate,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxItemText,
  ComboboxList,
  ComboboxTrigger,
  ComboboxValue,
};
