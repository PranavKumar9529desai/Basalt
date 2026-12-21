/**
 * INTERNAL menu adapters over the UI SDK menu parts.
 *
 * Not a public surface: `dropdown-menu.tsx` and `context-menu.tsx` bind these
 * adapters to their own slots and placement defaults. Import those surfaces.
 */

import {
  Menu as MenuPrimitive,
  MenuCheckboxItem as MenuCheckboxItemPrimitive,
  MenuContent as MenuContentPrimitive,
  MenuGroup as MenuGroupPrimitive,
  MenuGroupLabel as MenuGroupLabelPrimitive,
  MenuItem as MenuItemPrimitive,
  MenuItemIndicator as MenuItemIndicatorPrimitive,
  MenuRadioGroup as MenuRadioGroupPrimitive,
  MenuRadioItem as MenuRadioItemPrimitive,
  MenuSeparator as MenuSeparatorPrimitive,
  MenuShortcut as MenuShortcutPrimitive,
  MenuSub as MenuSubPrimitive,
  MenuSubContent as MenuSubContentPrimitive,
  MenuSubTrigger as MenuSubTriggerPrimitive,
  type MenuCheckedChangeReason,
  type MenuController,
  type MenuValueChangeReason,
} from "@ui-sdk/react/menu";
import { Icon } from "@workspace/ui/components/icons";
import { cn } from "@workspace/ui/lib/utils";
import * as React from "react";
import {
  menuContentClassName,
  resolveMenuPlacement,
  type ChangeDetails,
  type OpenChangeDetails,
  type PartRender,
  type PopupAlign,
  type PopupAnchor,
  type PopupFinalFocus,
  type PopupSide,
} from "./popup-placement";

export type MenuOpenChangeReason =
  | "trigger-press"
  | "trigger-hover"
  | "item-press"
  | "outside-press"
  | "escape-key"
  | "close-press"
  | "focus-out"
  | "window-blur"
  | "submenu-switch"
  | "parent-close"
  | "trigger-release"
  | "back"
  | "shortcut"
  | "swipe"
  | "anchor-hidden"
  | "imperative";

export type MenuOpenChangeDetails =
  OpenChangeDetails<MenuOpenChangeReason>;

/** Item-level check details: the shared change details (the item knows its own value). */
export type MenuCheckedChangeDetails =
  ChangeDetails<MenuCheckedChangeReason>;

/** Item-level radio details: the shared change details (the group knows its own name). */
export type MenuValueChangeDetails = ChangeDetails<MenuValueChangeReason>;

type MenuItemSelectHandler = (event: Event) => unknown;

export interface MenuTriggerStateProps {
  open: boolean;
  disabled: boolean;
}

interface MenuItemStateProps {
  highlighted: boolean;
  disabled: boolean;
  pending: boolean;
  error: unknown;
}

interface MenuCheckedItemStateProps {
  highlighted: boolean;
  disabled: boolean;
  checked: boolean;
}

interface MenuContentStateProps {
  open: boolean;
  nested: boolean;
  presentation: "popover" | "sheet";
  payload: unknown;
}

function useFallbackValue(value: string | undefined): string {
  const generated = React.useId().replace(/[^a-zA-Z0-9_-]/g, "");
  return value ?? generated;
}

// Root

export interface MenuRootAdapterProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean, details: MenuOpenChangeDetails) => void;
  controller?: MenuController;
  children?: React.ReactNode;
}

function MenuRootAdapter({ onOpenChange, ...props }: MenuRootAdapterProps) {
  return (
    <MenuPrimitive
      onOpenChange={
        onOpenChange
          ? (next, details) => onOpenChange(next, details)
          : undefined
      }
      {...props}
    />
  );
}

// Content


export interface MenuContentAdapterProps
  extends React.HTMLAttributes<HTMLDivElement> {
  side?: PopupSide;
  align?: PopupAlign;
  sideOffset?: number;
  alignOffset?: number;
  collisionPadding?: number;
  anchor?: PopupAnchor;
  finalFocus?: PopupFinalFocus;
  keepMounted?: boolean;
  render?: PartRender<MenuContentStateProps>;
  slot: string;
  surface: "dropdown" | "context";
  children?: React.ReactNode;
}

function MenuContentAdapter({
  className,
  side,
  align,
  sideOffset,
  alignOffset,
  collisionPadding,
  anchor,
  finalFocus,
  keepMounted,
  render,
  slot,
  surface,
  children,
  ...props
}: MenuContentAdapterProps) {
  const placement = resolveMenuPlacement(surface, {
    side,
    align,
    sideOffset,
    alignOffset,
    collisionPadding,
  });
  return (
    <MenuContentPrimitive
      side={placement.side}
      align={placement.align}
      sideOffset={placement.sideOffset}
      alignOffset={placement.alignOffset}
      collisionPadding={placement.collisionPadding}
      anchor={anchor}
      finalFocus={finalFocus}
      keepMounted={keepMounted}
      render={render ?? <div data-slot={slot} />}
      className={cn(menuContentClassName(), className)}
      {...props}
    >
      {children}
    </MenuContentPrimitive>
  );
}

interface MenuSubContentAdapterProps extends MenuContentAdapterProps {}

function MenuSubContentAdapter({
  className,
  side,
  align,
  sideOffset,
  alignOffset,
  collisionPadding,
  anchor,
  finalFocus,
  keepMounted,
  render,
  slot,
  surface,
  children,
  ...props
}: MenuSubContentAdapterProps) {
  const placement = resolveMenuPlacement(surface, {
    side: side ?? "right",
    align,
    sideOffset,
    alignOffset,
    collisionPadding,
  });
  return (
    <MenuSubContentPrimitive
      side={placement.side}
      align={placement.align}
      sideOffset={placement.sideOffset}
      alignOffset={placement.alignOffset}
      collisionPadding={placement.collisionPadding}
      anchor={anchor}
      finalFocus={finalFocus}
      keepMounted={keepMounted}
      render={render ?? <div data-slot={slot} />}
      className={cn(menuContentClassName(), className)}
      {...props}
    >
      {children}
    </MenuSubContentPrimitive>
  );
}

// Group and label

export interface MenuGroupAdapterProps
  extends React.HTMLAttributes<HTMLDivElement> {
  slot: string;
  children?: React.ReactNode;
}

function MenuGroupAdapter({
  slot,
  children,
  ...props
}: MenuGroupAdapterProps) {
  return (
    <MenuGroupPrimitive render={<div data-slot={slot} />} {...props}>
      {children}
    </MenuGroupPrimitive>
  );
}

export interface MenuLabelAdapterProps
  extends React.HTMLAttributes<HTMLDivElement> {
  slot: string;
  children?: React.ReactNode;
}

function MenuLabelAdapter({
  className,
  slot,
  children,
  ...props
}: MenuLabelAdapterProps) {
  return (
    <MenuGroupLabelPrimitive
      render={<div data-slot={slot} />}
      className={cn(
        "px-2 py-1 sat-type-body font-medium text-[var(--sat-text-muted)]",
        className,
      )}
      {...props}
    >
      {children}
    </MenuGroupLabelPrimitive>
  );
}

// Items

const MENU_ITEM_CLASS =
  "group/menu-item relative flex cursor-pointer items-center gap-2 rounded-[6px] px-2 py-1 sat-type-body text-[var(--sat-text-primary)] outline-hidden select-none data-[highlighted]:bg-[color-mix(in_oklch,var(--sat-text-primary)_7%,transparent)] data-[highlighted]:text-[var(--sat-text-primary)] data-[variant=destructive]:text-[var(--sat-state-danger)] data-[variant=destructive]:data-[highlighted]:bg-[var(--sat-state-danger)]/10 data-[variant=destructive]:data-[highlighted]:text-[var(--sat-state-danger)] data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0";

const MENU_CHECKABLE_CLASS =
  "relative flex cursor-pointer items-center gap-2 rounded-[6px] py-1 pr-8 pl-2 sat-type-body text-[var(--sat-text-primary)] outline-hidden select-none data-[highlighted]:bg-[color-mix(in_oklch,var(--sat-text-primary)_7%,transparent)] data-[highlighted]:text-[var(--sat-text-primary)] data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0";

export interface MenuItemAdapterProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "onSelect"> {
  variant?: "default" | "destructive";
  value?: string;
  label?: string;
  disabled?: boolean;
  shortcut?: string;
  closeOnSelect?: boolean;
  onSelect?: MenuItemSelectHandler;
  render?: PartRender<MenuItemStateProps>;
  slot: string;
  children?: React.ReactNode;
}

function MenuItemAdapter({
  className,
  variant = "default",
  value,
  label,
  disabled,
  shortcut,
  closeOnSelect,
  onSelect,
  onClick,
  render,
  slot,
  children,
  ...props
}: MenuItemAdapterProps) {
  return (
    <MenuItemPrimitive
      value={value}
      label={label}
      disabled={disabled}
      destructive={variant === "destructive" || undefined}
      data-agent-confirm={variant === "destructive" ? "Destructive action" : undefined}
      shortcut={shortcut}
      closeOnSelect={closeOnSelect}
      onSelect={onSelect ? (event) => onSelect(event) : undefined}
      onClick={disabled ? undefined : onClick}
      data-variant={variant}
      render={render ?? <div data-slot={slot} />}
      className={cn(MENU_ITEM_CLASS, className)}
      {...props}
    >
      {children}
    </MenuItemPrimitive>
  );
}

export interface MenuCheckboxItemAdapterProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "onSelect"> {
  value?: string;
  label?: string;
  disabled?: boolean;
  checked?: boolean;
  defaultChecked?: boolean;
  closeOnSelect?: boolean;
  onCheckedChange?: (
    checked: boolean,
    details: MenuCheckedChangeDetails,
  ) => void;
  render?: PartRender<MenuCheckedItemStateProps>;
  slot: string;
  children?: React.ReactNode;
}

function MenuCheckboxItemAdapter({
  className,
  children,
  checked,
  defaultChecked,
  value,
  label,
  disabled,
  closeOnSelect,
  onCheckedChange,
  onClick,
  render,
  slot,
  ...props
}: MenuCheckboxItemAdapterProps) {
  const itemValue = useFallbackValue(value);
  return (
    <MenuCheckboxItemPrimitive
      value={itemValue}
      label={label}
      disabled={disabled}
      checked={checked}
      defaultChecked={defaultChecked}
      closeOnSelect={closeOnSelect}
      onCheckedChange={
        onCheckedChange
          ? (next, details) => onCheckedChange(next, details)
          : undefined
      }
      onClick={disabled ? undefined : onClick}
      render={render ?? <div data-slot={slot} />}
      className={cn(MENU_CHECKABLE_CLASS, className)}
      {...props}
    >
      <span className="pointer-events-none absolute right-2 flex items-center">
        <MenuItemIndicatorPrimitive>
          <Icon name="check" />
        </MenuItemIndicatorPrimitive>
      </span>
      {children}
    </MenuCheckboxItemPrimitive>
  );
}

export interface MenuRadioGroupAdapterProps
  extends Omit<
    React.HTMLAttributes<HTMLDivElement>,
    "onChange" | "onSelect" | "defaultValue"
  > {
  value?: string | null;
  defaultValue?: string | null;
  name?: string;
  onValueChange?: (value: string, details: MenuValueChangeDetails) => void;
  render?: PartRender<{ value: string | null }>;
  slot: string;
  children?: React.ReactNode;
}

function MenuRadioGroupAdapter({
  value,
  defaultValue,
  name,
  onValueChange,
  render,
  slot,
  children,
  ...props
}: MenuRadioGroupAdapterProps) {
  return (
    <MenuRadioGroupPrimitive
      value={value}
      defaultValue={defaultValue}
      name={name}
      onValueChange={
        onValueChange
          ? (next, details) => onValueChange(next, details)
          : undefined
      }
      render={render ?? <div data-slot={slot} />}
      {...props}
    >
      {children}
    </MenuRadioGroupPrimitive>
  );
}

export interface MenuRadioItemAdapterProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "onSelect"> {
  value?: string;
  label?: string;
  disabled?: boolean;
  closeOnSelect?: boolean;
  render?: PartRender<MenuCheckedItemStateProps>;
  slot: string;
  children?: React.ReactNode;
}

function MenuRadioItemAdapter({
  className,
  children,
  value,
  label,
  disabled,
  closeOnSelect,
  onClick,
  render,
  slot,
  ...props
}: MenuRadioItemAdapterProps) {
  const itemValue = useFallbackValue(value);
  return (
    <MenuRadioItemPrimitive
      value={itemValue}
      label={label}
      disabled={disabled}
      closeOnSelect={closeOnSelect}
      onClick={disabled ? undefined : onClick}
      render={render ?? <div data-slot={slot} />}
      className={cn(MENU_CHECKABLE_CLASS, className)}
      {...props}
    >
      <span className="pointer-events-none absolute right-2 flex items-center">
        <MenuItemIndicatorPrimitive>
          <Icon name="check" />
        </MenuItemIndicatorPrimitive>
      </span>
      {children}
    </MenuRadioItemPrimitive>
  );
}

export interface MenuSeparatorAdapterProps
  extends React.HTMLAttributes<HTMLDivElement> {
  slot: string;
}

function MenuSeparatorAdapter({
  className,
  slot,
  ...props
}: MenuSeparatorAdapterProps) {
  return (
    <MenuSeparatorPrimitive
      render={<div data-slot={slot} />}
      className={cn("-mx-1.5 my-1.5 h-px bg-[var(--sat-layout-border)]", className)}
      {...props}
    />
  );
}

export interface MenuSubAdapterProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean, details: MenuOpenChangeDetails) => void;
  controller?: MenuController;
  children?: React.ReactNode;
}

function MenuSubAdapter({ onOpenChange, ...props }: MenuSubAdapterProps) {
  return (
    <MenuSubPrimitive
      onOpenChange={
        onOpenChange
          ? (next, details) => onOpenChange(next, details)
          : undefined
      }
      {...props}
    />
  );
}

const MENU_SUB_TRIGGER_CLASS =
  "group/menu-item flex cursor-pointer items-center gap-2 rounded-[6px] px-2 py-1 sat-type-body text-[var(--sat-text-primary)] outline-hidden select-none data-[highlighted]:bg-[color-mix(in_oklch,var(--sat-text-primary)_7%,transparent)] data-[highlighted]:text-[var(--sat-text-primary)] data-open:bg-[color-mix(in_oklch,var(--sat-text-primary)_7%,transparent)] data-open:text-[var(--sat-text-primary)] [&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0";

export interface MenuSubTriggerAdapterProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "onSelect"> {
  disabled?: boolean;
  render?: PartRender<MenuTriggerStateProps>;
  slot: string;
  children?: React.ReactNode;
}

function MenuSubTriggerAdapter({
  className,
  disabled,
  children,
  render,
  slot,
  ...props
}: MenuSubTriggerAdapterProps) {
  return (
    <MenuSubTriggerPrimitive
      disabled={disabled}
      render={render ?? <div data-slot={slot} />}
      className={cn(MENU_SUB_TRIGGER_CLASS, className)}
      {...props}
    >
      {children}
      <Icon name="chevron-right" className="ml-auto" />
    </MenuSubTriggerPrimitive>
  );
}

export interface MenuShortcutAdapterProps
  extends React.HTMLAttributes<HTMLSpanElement> {
  slot: string;
}

function MenuShortcutAdapter({
  className,
  slot,
  ...props
}: MenuShortcutAdapterProps) {
  return (
    <MenuShortcutPrimitive
      render={<span data-slot={slot} />}
      className={cn(
        "ml-auto sat-type-compact tracking-widest text-[var(--sat-text-muted)] group-data-[highlighted]/menu-item:text-[var(--sat-text-primary)]",
        className,
      )}
      {...props}
    />
  );
}

export {
  MenuRootAdapter,
  MenuContentAdapter,
  MenuSubContentAdapter,
  MenuGroupAdapter,
  MenuLabelAdapter,
  MenuItemAdapter,
  MenuCheckboxItemAdapter,
  MenuRadioGroupAdapter,
  MenuRadioItemAdapter,
  MenuSeparatorAdapter,
  MenuSubAdapter,
  MenuSubTriggerAdapter,
  MenuShortcutAdapter,
};
