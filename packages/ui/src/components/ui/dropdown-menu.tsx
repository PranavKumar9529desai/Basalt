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
  MenuTrigger as MenuTriggerPrimitive,
} from "@ui-sdk/react/menu";
import { Icon } from "@workspace/ui/components/icons";
import { cn } from "@workspace/ui/lib/utils";
import * as React from "react";
import {
  resolvePopupPlacement,
  type PopupAlign,
  type PopupAnchor,
  type PopupFinalFocus,
  type PopupSide,
} from "./popup-surface";

/**
 * Menu adapters over the UI SDK menu parts, shared by the dropdown and
 * context surfaces. The `*Adapter` components carry the item chrome and
 * placement resolution; each public surface binds its own slots and
 * placement defaults.
 */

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

export interface MenuOpenChangeDetails {
  reason: MenuOpenChangeReason;
}

type MenuItemSelectHandler = (event: Event) => unknown;

interface MenuTriggerStateProps {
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

type PartRender<State> =
  | React.ReactElement
  | ((props: Record<string, unknown>, state: State) => React.ReactElement);

function useFallbackValue(value: string | undefined): string {
  const generated = React.useId().replace(/[^a-zA-Z0-9_-]/g, "");
  return value ?? generated;
}

// Root

export interface MenuRootAdapterProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean, details: MenuOpenChangeDetails) => void;
  children?: React.ReactNode;
}

function MenuRootAdapter({ onOpenChange, ...props }: MenuRootAdapterProps) {
  return (
    <MenuPrimitive
      onOpenChange={
        onOpenChange
          ? (next, details) => onOpenChange(next, { reason: details.reason })
          : undefined
      }
      {...props}
    />
  );
}

// Content

const MENU_CONTENT_CLASS =
  "data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 data-closed:zoom-out-95 data-open:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 max-h-[min(var(--available-height),calc(100vh-1.5rem))] max-w-[calc(100vw-1.5rem)] origin-(--transform-origin) min-w-40 overflow-x-hidden overflow-y-auto overscroll-contain rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] p-1.5 shadow-2xl outline-hidden";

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

function resolveMenuPlacement(
  surface: "dropdown" | "context",
  props: MenuContentAdapterProps,
) {
  return resolvePopupPlacement({
    side: props.side ?? (surface === "context" ? "right" : undefined),
    align: props.align ?? "start",
    sideOffset:
      props.sideOffset ?? (surface === "context" ? 0 : 2),
    alignOffset: props.alignOffset ?? (surface === "context" ? 4 : undefined),
    collisionPadding: props.collisionPadding,
  });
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
    slot,
    surface,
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
      className={cn(MENU_CONTENT_CLASS, className)}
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
    slot,
    surface,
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
      className={cn(MENU_CONTENT_CLASS, className)}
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
  inset?: boolean;
  slot: string;
  children?: React.ReactNode;
}

function MenuLabelAdapter({
  className,
  inset,
  slot,
  children,
  ...props
}: MenuLabelAdapterProps) {
  return (
    <MenuGroupLabelPrimitive
      data-inset={inset}
      render={<div data-slot={slot} />}
      className={cn(
        "px-2 py-1 sat-type-body font-medium text-[var(--sat-text-muted)] data-inset:pl-7",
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
  "group/menu-item relative flex cursor-pointer items-center gap-2 rounded-[var(--sat-radius-sm)] px-2 py-1 sat-type-body text-[var(--sat-text-primary)] outline-hidden select-none data-[highlighted]:bg-[var(--sat-surface-3)] data-[highlighted]:text-[var(--sat-text-primary)] data-[variant=destructive]:text-[var(--sat-state-danger)] data-[variant=destructive]:data-[highlighted]:bg-[var(--sat-state-danger)]/10 data-[variant=destructive]:data-[highlighted]:text-[var(--sat-state-danger)] data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-inset:pl-7 [&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0";

const MENU_CHECKABLE_CLASS =
  "relative flex cursor-pointer items-center gap-2 rounded-[var(--sat-radius-sm)] py-1 pr-8 pl-2 sat-type-body text-[var(--sat-text-primary)] outline-hidden select-none data-[highlighted]:bg-[var(--sat-surface-3)] data-[highlighted]:text-[var(--sat-text-primary)] data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-inset:pl-7 [&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0";

export interface MenuItemAdapterProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "onSelect"> {
  inset?: boolean;
  variant?: "default" | "destructive";
  value?: string;
  label?: string;
  disabled?: boolean;
  shortcut?: string;
  closeOnSelect?: boolean;
  closeOnClick?: boolean;
  onSelect?: MenuItemSelectHandler;
  render?: PartRender<MenuItemStateProps>;
  slot: string;
  children?: React.ReactNode;
}

function MenuItemAdapter({
  className,
  inset,
  variant = "default",
  value,
  label,
  disabled,
  shortcut,
  closeOnSelect,
  closeOnClick,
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
      shortcut={shortcut}
      closeOnSelect={closeOnSelect ?? closeOnClick}
      onSelect={onSelect ? (event) => onSelect(event) : undefined}
      onClick={disabled ? undefined : onClick}
      data-inset={inset}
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
  inset?: boolean;
  value?: string;
  label?: string;
  disabled?: boolean;
  checked?: boolean;
  defaultChecked?: boolean;
  closeOnSelect?: boolean;
  closeOnClick?: boolean;
  onCheckedChange?: (checked: boolean) => void;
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
  closeOnClick,
  onCheckedChange,
  onClick,
  inset,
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
      closeOnSelect={closeOnSelect ?? closeOnClick}
      onCheckedChange={
        onCheckedChange ? (next) => onCheckedChange(next) : undefined
      }
      onClick={disabled ? undefined : onClick}
      data-inset={inset}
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
  onValueChange?: (value: string) => void;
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
        onValueChange ? (next) => onValueChange(next) : undefined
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
  inset?: boolean;
  value?: string;
  label?: string;
  disabled?: boolean;
  closeOnSelect?: boolean;
  closeOnClick?: boolean;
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
  closeOnClick,
  onClick,
  inset,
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
      closeOnSelect={closeOnSelect ?? closeOnClick}
      onClick={disabled ? undefined : onClick}
      data-inset={inset}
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
  children?: React.ReactNode;
}

function MenuSubAdapter({ onOpenChange, ...props }: MenuSubAdapterProps) {
  return (
    <MenuSubPrimitive
      onOpenChange={
        onOpenChange
          ? (next, details) => onOpenChange(next, { reason: details.reason })
          : undefined
      }
      {...props}
    />
  );
}

const MENU_SUB_TRIGGER_CLASS =
  "group/menu-item flex cursor-pointer items-center gap-2 rounded-[var(--sat-radius-sm)] px-2 py-1 sat-type-body text-[var(--sat-text-primary)] outline-hidden select-none data-[highlighted]:bg-[var(--sat-surface-3)] data-[highlighted]:text-[var(--sat-text-primary)] data-open:bg-[var(--sat-surface-3)] data-open:text-[var(--sat-text-primary)] data-inset:pl-7 [&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0";

export interface MenuSubTriggerAdapterProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "onSelect"> {
  inset?: boolean;
  disabled?: boolean;
  render?: PartRender<MenuTriggerStateProps>;
  slot: string;
  children?: React.ReactNode;
}

function MenuSubTriggerAdapter({
  className,
  inset,
  disabled,
  children,
  render,
  slot,
  ...props
}: MenuSubTriggerAdapterProps) {
  return (
    <MenuSubTriggerPrimitive
      disabled={disabled}
      data-inset={inset}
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

// Dropdown surface

interface DropdownMenuTriggerProps
  extends Omit<
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    "value" | "defaultValue" | "onChange"
  > {
  focusableWhenDisabled?: boolean;
  render?: PartRender<MenuTriggerStateProps>;
  children?: React.ReactNode;
}

function DropdownMenu(props: MenuRootAdapterProps) {
  return <MenuRootAdapter {...props} />;
}

function DropdownMenuTrigger({
  className,
  focusableWhenDisabled,
  render,
  children,
  ...props
}: DropdownMenuTriggerProps) {
  return (
    <MenuTriggerPrimitive
      focusableWhenDisabled={focusableWhenDisabled}
      render={
        render ?? (
          <button data-slot="dropdown-menu-trigger">{children}</button>
        )
      }
      className={cn("cursor-pointer select-none", className)}
      {...props}
    >
      {children}
    </MenuTriggerPrimitive>
  );
}

function DropdownMenuPortal({ children }: { children?: React.ReactNode }) {
  return <>{children}</>;
}

interface DropdownMenuContentProps
  extends Omit<MenuContentAdapterProps, "slot" | "surface"> {}

function DropdownMenuContent(props: DropdownMenuContentProps) {
  return (
    <MenuContentAdapter slot="dropdown-menu-content" surface="dropdown" {...props} />
  );
}

interface DropdownMenuGroupProps extends Omit<MenuGroupAdapterProps, "slot"> {}

function DropdownMenuGroup(props: DropdownMenuGroupProps) {
  return <MenuGroupAdapter slot="dropdown-menu-group" {...props} />;
}

interface DropdownMenuLabelProps extends Omit<MenuLabelAdapterProps, "slot"> {}

function DropdownMenuLabel(props: DropdownMenuLabelProps) {
  return <MenuLabelAdapter slot="dropdown-menu-label" {...props} />;
}

interface DropdownMenuItemProps extends Omit<MenuItemAdapterProps, "slot"> {}

function DropdownMenuItem(props: DropdownMenuItemProps) {
  return <MenuItemAdapter slot="dropdown-menu-item" {...props} />;
}

interface DropdownMenuCheckboxItemProps
  extends Omit<MenuCheckboxItemAdapterProps, "slot"> {}

function DropdownMenuCheckboxItem(props: DropdownMenuCheckboxItemProps) {
  return (
    <MenuCheckboxItemAdapter slot="dropdown-menu-checkbox-item" {...props} />
  );
}

interface DropdownMenuRadioGroupProps
  extends Omit<MenuRadioGroupAdapterProps, "slot"> {}

function DropdownMenuRadioGroup(props: DropdownMenuRadioGroupProps) {
  return <MenuRadioGroupAdapter slot="dropdown-menu-radio-group" {...props} />;
}

interface DropdownMenuRadioItemProps
  extends Omit<MenuRadioItemAdapterProps, "slot"> {}

function DropdownMenuRadioItem(props: DropdownMenuRadioItemProps) {
  return <MenuRadioItemAdapter slot="dropdown-menu-radio-item" {...props} />;
}

interface DropdownMenuSeparatorProps
  extends Omit<MenuSeparatorAdapterProps, "slot"> {}

function DropdownMenuSeparator(props: DropdownMenuSeparatorProps) {
  return <MenuSeparatorAdapter slot="dropdown-menu-separator" {...props} />;
}

function DropdownMenuSub(props: MenuSubAdapterProps) {
  return <MenuSubAdapter {...props} />;
}

interface DropdownMenuSubTriggerProps
  extends Omit<MenuSubTriggerAdapterProps, "slot"> {}

function DropdownMenuSubTrigger(props: DropdownMenuSubTriggerProps) {
  return <MenuSubTriggerAdapter slot="dropdown-menu-sub-trigger" {...props} />;
}

interface DropdownMenuSubContentProps
  extends Omit<MenuContentAdapterProps, "slot" | "surface"> {}

function DropdownMenuSubContent({
  className,
  ...props
}: DropdownMenuSubContentProps) {
  return (
    <MenuSubContentAdapter
      slot="dropdown-menu-sub-content"
      surface="dropdown"
      className={className ?? "shadow-lg"}
      {...props}
    />
  );
}

interface DropdownMenuShortcutProps
  extends Omit<MenuShortcutAdapterProps, "slot"> {}

function DropdownMenuShortcut(props: DropdownMenuShortcutProps) {
  return <MenuShortcutAdapter slot="dropdown-menu-shortcut" {...props} />;
}

export {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuPortal,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
  DropdownMenuShortcut,
};
