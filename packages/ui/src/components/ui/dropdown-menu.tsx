import {
  MenuTrigger as MenuTriggerPrimitive,
  createMenuController,
} from "@ui-sdk/react/menu";
import { cn } from "@workspace/ui/lib/utils";
import type { PartRender } from "./popup-placement";
import * as React from "react";
import {
  MenuCheckboxItemAdapter,
  MenuContentAdapter,
  MenuGroupAdapter,
  MenuItemAdapter,
  MenuLabelAdapter,
  MenuRadioGroupAdapter,
  MenuRadioItemAdapter,
  MenuRootAdapter,
  MenuSeparatorAdapter,
  type MenuCheckboxItemAdapterProps,
  type MenuContentAdapterProps,
  type MenuGroupAdapterProps,
  type MenuItemAdapterProps,
  type MenuLabelAdapterProps,
  type MenuRadioGroupAdapterProps,
  type MenuRadioItemAdapterProps,
  type MenuRootAdapterProps,
  type MenuSeparatorAdapterProps,
  type MenuTriggerStateProps,
} from "./menu-shared";

export type {
  MenuCheckedChangeDetails,
  MenuOpenChangeDetails,
  MenuOpenChangeReason,
  MenuValueChangeDetails,
} from "./menu-shared";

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
      render={render ?? <button>{children}</button>}
      className={cn("cursor-pointer select-none", className)}
      {...props}
    >
      {children}
    </MenuTriggerPrimitive>
  );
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

export {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  createMenuController,
};
