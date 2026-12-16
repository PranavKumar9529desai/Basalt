import {
  Autocomplete as AutocompletePrimitive,
  AutocompleteClear as AutocompleteClearPrimitive,
  AutocompleteContent as AutocompleteContentPrimitive,
  AutocompleteEmpty as AutocompleteEmptyPrimitive,
  AutocompleteGroup as AutocompleteGroupPrimitive,
  AutocompleteGroupLabel as AutocompleteGroupLabelPrimitive,
  AutocompleteInput as AutocompleteInputPrimitive,
  AutocompleteItem as AutocompleteItemPrimitive,
  AutocompleteItemIcon as AutocompleteItemIconPrimitive,
  AutocompleteItemText as AutocompleteItemTextPrimitive,
  AutocompleteLabel as AutocompleteLabelPrimitive,
  AutocompleteList as AutocompleteListPrimitive,
  AutocompleteSeparator as AutocompleteSeparatorPrimitive,
  AutocompleteTrigger as AutocompleteTriggerPrimitive,
  type AutocompleteSubmitDetails,
  type AutocompleteValueChangeDetails,
  type ListData,
} from "@ui-sdk/react/autocomplete";
import { cn } from "@workspace/ui/lib/utils";
import type * as React from "react";
import { Icon } from "../icons";
import {
  resolvePopupPlacement,
  selectContentClassName,
  type PartRender,
  type PopupAlign,
  type PopupAnchor,
  type PopupSide,
} from "./popup-placement";

export type { AutocompleteSubmitDetails, AutocompleteValueChangeDetails };

export type AutocompleteItemData = ListData<string>[number];

export type AutocompleteProps = Omit<
  React.ComponentProps<typeof AutocompletePrimitive>,
  "items" | "onValueChange" | "onSubmit" | "presentation" | "children"
> & {
  items?: readonly AutocompleteItemData[];
  onValueChange?: (value: string, details: AutocompleteValueChangeDetails) => void;
  onSubmit?: (value: string, details: AutocompleteSubmitDetails) => void;
  children?: React.ReactNode;
};

function toVendorItems(items: AutocompleteProps["items"]): ListData<string> | undefined {
  return items ? [...items] : undefined;
}

function Autocomplete({ items, onValueChange, onSubmit, ...props }: AutocompleteProps) {
  return (
    <AutocompletePrimitive
      items={toVendorItems(items)}
      onValueChange={onValueChange}
      onSubmit={onSubmit}
      {...props}
    />
  );
}

const AUTOCOMPLETE_INPUT_CLASS =
  "h-[30px] min-w-0 flex-1 bg-transparent px-2 sat-type-compact text-[var(--sat-text-primary)] outline-hidden placeholder:text-[var(--sat-text-faint)] disabled:cursor-not-allowed disabled:opacity-50";

export interface AutocompleteInputStateProps {
  open: boolean;
  disabled: boolean;
  readOnly: boolean;
  required: boolean;
}

export interface AutocompleteInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "defaultValue" | "children" | "readOnly" | "size"> {
  render?: PartRender<AutocompleteInputStateProps>;
  ref?: React.Ref<HTMLInputElement>;
}

function AutocompleteInput({ className, ref, ...props }: AutocompleteInputProps) {
  return (
    <AutocompleteInputPrimitive
      data-slot="autocomplete-input"
      ref={ref}
      className={cn(AUTOCOMPLETE_INPUT_CLASS, className)}
      {...props}
    />
  );
}

export interface AutocompleteLabelProps extends React.ComponentProps<"label"> {
  render?: PartRender<Record<string, never>>;
}

function AutocompleteLabel({ className, ...props }: AutocompleteLabelProps) {
  return (
    <AutocompleteLabelPrimitive
      data-slot="autocomplete-label"
      className={cn("sat-type-compact font-medium text-[var(--sat-text-secondary)]", className)}
      {...props}
    />
  );
}

export interface AutocompleteTriggerProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "value" | "defaultValue" | "onChange" | "onSelect"> {
  "aria-label": string;
  render?: PartRender<{ open: boolean; disabled: boolean }>;
}

function AutocompleteTrigger({ className, children, ...props }: AutocompleteTriggerProps) {
  return (
    <AutocompleteTriggerPrimitive
      data-slot="autocomplete-trigger"
      className={cn(
        "grid size-[30px] place-items-center rounded-[5px] text-[var(--sat-text-muted)] outline-hidden hover:text-[var(--sat-text-primary)] disabled:pointer-events-none disabled:opacity-50",
        className,
      )}
      {...props}
    >
      {children ?? <Icon name="chevron-down" size={14} />}
    </AutocompleteTriggerPrimitive>
  );
}

export interface AutocompleteClearProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "value" | "defaultValue" | "onChange" | "onSelect"> {
  "aria-label": string;
  keepMounted?: boolean;
  render?: PartRender<{ disabled: boolean }>;
}

function AutocompleteClear({ className, children, ...props }: AutocompleteClearProps) {
  return (
    <AutocompleteClearPrimitive
      data-slot="autocomplete-clear"
      className={cn(
        "grid size-[30px] place-items-center rounded-[5px] text-[var(--sat-text-muted)] outline-hidden hover:text-[var(--sat-text-primary)] disabled:pointer-events-none disabled:opacity-50",
        className,
      )}
      {...props}
    >
      {children ?? <Icon name="x" size={14} />}
    </AutocompleteClearPrimitive>
  );
}

export interface AutocompleteContentStateProps {
  open: boolean;
  presentation: "popover" | "sheet";
}

export interface AutocompleteContentProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "children"> {
  side?: PopupSide;
  align?: PopupAlign;
  sideOffset?: number;
  alignOffset?: number;
  collisionPadding?: number;
  anchor?: PopupAnchor;
  keepMounted?: boolean;
  render?: PartRender<AutocompleteContentStateProps>;
  children?: React.ReactNode;
}

function AutocompleteContent({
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
}: AutocompleteContentProps) {
  const placement = resolvePopupPlacement({
    side,
    align: align ?? "start",
    sideOffset,
    alignOffset,
    collisionPadding,
  });
  return (
    <AutocompleteContentPrimitive
      data-slot="autocomplete-content"
      side={placement.side}
      align={placement.align}
      sideOffset={placement.sideOffset}
      alignOffset={placement.alignOffset}
      collisionPadding={placement.collisionPadding}
      anchor={anchor}
      keepMounted={keepMounted}
      className={cn(selectContentClassName(), "min-w-[min(var(--anchor-width),20rem)]", className)}
      {...props}
    >
      {children}
    </AutocompleteContentPrimitive>
  );
}

export interface AutocompleteListStateProps {
  items: ListData<string>;
  status: "idle" | "loading" | "error";
  open: boolean;
  presentation: "popover" | "sheet";
}

export interface AutocompleteListProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "children"> {
  render?: PartRender<AutocompleteListStateProps>;
  children?: React.ReactNode | ((state: AutocompleteListStateProps) => React.ReactNode);
}

function AutocompleteList({ className, children, ...props }: AutocompleteListProps) {
  return (
    <AutocompleteListPrimitive
      data-slot="autocomplete-list"
      className={cn("flex flex-col", className)}
      {...props}
    >
      {children}
    </AutocompleteListPrimitive>
  );
}

export interface AutocompleteItemStateProps {
  highlighted: boolean;
  disabled: boolean;
}

export interface AutocompleteItemProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "onSelect"> {
  value: string;
  label?: string;
  keywords?: string[];
  disabled?: boolean;
  index?: number;
  render?: PartRender<AutocompleteItemStateProps>;
  children?: React.ReactNode;
}

function AutocompleteItem({ className, ...props }: AutocompleteItemProps) {
  return (
    <AutocompleteItemPrimitive
      data-slot="autocomplete-item"
      className={cn(
        "flex cursor-pointer items-center gap-2 rounded-xs px-2 py-1.5 sat-type-compact text-[var(--sat-text-secondary)] outline-hidden select-none data-[highlighted]:bg-[var(--sat-surface-3)] data-[highlighted]:text-[var(--sat-text-primary)] data-[selected]:text-[var(--sat-accent-primary)] data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export interface AutocompleteItemIconProps extends React.HTMLAttributes<HTMLSpanElement> {
  mirror?: boolean;
  render?: PartRender<{ mirror: boolean }>;
}

function AutocompleteItemIcon({ className, ...props }: AutocompleteItemIconProps) {
  return (
    <AutocompleteItemIconPrimitive
      data-slot="autocomplete-item-icon"
      className={cn("shrink-0 text-[var(--sat-text-muted)] [&_svg]:size-3", className)}
      {...props}
    />
  );
}

export type AutocompleteItemTextProps = React.ComponentProps<typeof AutocompleteItemTextPrimitive>;

function AutocompleteItemText({ className, children, ...props }: AutocompleteItemTextProps) {
  return (
    <AutocompleteItemTextPrimitive
      data-slot="autocomplete-item-text"
      className={cn("[&_mark]:bg-[var(--sat-highlight-bg)] min-w-0 flex-1 truncate", className)}
      {...props}
    >
      {children}
    </AutocompleteItemTextPrimitive>
  );
}

export interface AutocompleteEmptyStateProps {
  query: string;
  empty: boolean;
  loading: boolean;
}

export interface AutocompleteEmptyProps extends Omit<React.HTMLAttributes<HTMLDivElement>, "children"> {
  render?: PartRender<AutocompleteEmptyStateProps>;
  children?: React.ReactNode | ((state: AutocompleteEmptyStateProps) => React.ReactNode);
}

function AutocompleteEmpty({ className, children, ...props }: AutocompleteEmptyProps) {
  return (
    <AutocompleteEmptyPrimitive
      data-slot="autocomplete-empty"
      className={cn("px-2 py-3 text-center sat-type-compact text-[var(--sat-text-muted)]", className)}
      {...props}
    >
      {children}
    </AutocompleteEmptyPrimitive>
  );
}

export interface AutocompleteGroupProps extends React.HTMLAttributes<HTMLDivElement> {
  render?: PartRender<Record<string, never>>;
}

function AutocompleteGroup({ className, ...props }: AutocompleteGroupProps) {
  return <AutocompleteGroupPrimitive data-slot="autocomplete-group" className={className} {...props} />;
}

export interface AutocompleteGroupLabelProps extends React.HTMLAttributes<HTMLDivElement> {
  render?: PartRender<Record<string, never>>;
}

function AutocompleteGroupLabel({ className, ...props }: AutocompleteGroupLabelProps) {
  return (
    <AutocompleteGroupLabelPrimitive
      data-slot="autocomplete-group-label"
      className={cn("px-2 py-1.5 sat-type-micro text-[var(--sat-text-muted)]", className)}
      {...props}
    />
  );
}

export interface AutocompleteSeparatorProps extends React.HTMLAttributes<HTMLDivElement> {
  render?: PartRender<Record<string, never>>;
}

function AutocompleteSeparator({ className, ...props }: AutocompleteSeparatorProps) {
  return (
    <AutocompleteSeparatorPrimitive
      data-slot="autocomplete-separator"
      className={cn("my-1 h-px bg-[var(--sat-layout-border)]", className)}
      {...props}
    />
  );
}

export {
  Autocomplete,
  AutocompleteClear,
  AutocompleteContent,
  AutocompleteEmpty,
  AutocompleteGroup,
  AutocompleteGroupLabel,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteItemIcon,
  AutocompleteItemText,
  AutocompleteLabel,
  AutocompleteList,
  AutocompleteSeparator,
  AutocompleteTrigger,
};
