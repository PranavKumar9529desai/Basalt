import {
  MenuContextTrigger as MenuContextTriggerPrimitive,
  createMenuController,
  type MenuController,
} from "@ui-sdk/react/menu";
import { cn } from "@workspace/ui/lib/utils";
import type * as React from "react";
import type { PartRender } from "./popup-placement";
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
  MenuShortcutAdapter,
  MenuSubAdapter,
  MenuSubContentAdapter,
  MenuSubTriggerAdapter,
  type MenuCheckboxItemAdapterProps,
  type MenuContentAdapterProps,
  type MenuGroupAdapterProps,
  type MenuItemAdapterProps,
  type MenuLabelAdapterProps,
  type MenuOpenChangeDetails,
  type MenuRadioGroupAdapterProps,
  type MenuRadioItemAdapterProps,
  type MenuSeparatorAdapterProps,
  type MenuShortcutAdapterProps,
  type MenuSubAdapterProps,
  type MenuSubTriggerAdapterProps,
} from "./dropdown-menu";

interface ContextMenuProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean, details: MenuOpenChangeDetails) => void;
  controller?: MenuController;
  children?: React.ReactNode;
}

function ContextMenu(props: ContextMenuProps) {
  return <MenuRootAdapter {...props} />;
}

export interface ContextMenuTriggerStateProps {
  open: boolean;
  disabled: boolean;
}

interface ContextMenuTriggerProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "onSelect"> {
  disabled?: boolean;
  render?: PartRender<ContextMenuTriggerStateProps>;
  children?: React.ReactNode;
}

function ContextMenuTrigger({
  className,
  disabled,
  render,
  children,
  ...props
}: ContextMenuTriggerProps) {
  return (
    <MenuContextTriggerPrimitive
      disabled={disabled}
      render={render ?? <div />}
      className={cn("select-none", className)}
      {...props}
    >
      {children}
    </MenuContextTriggerPrimitive>
  );
}

interface ContextMenuContentProps
  extends Omit<MenuContentAdapterProps, "slot" | "surface"> {}

function ContextMenuContent(props: ContextMenuContentProps) {
  return (
    <MenuContentAdapter slot="context-menu-content" surface="context" {...props} />
  );
}

interface ContextMenuItemProps extends Omit<MenuItemAdapterProps, "slot"> {}

function ContextMenuItem(props: ContextMenuItemProps) {
  return <MenuItemAdapter slot="context-menu-item" {...props} />;
}

interface ContextMenuCheckboxItemProps
  extends Omit<MenuCheckboxItemAdapterProps, "slot"> {}

function ContextMenuCheckboxItem(props: ContextMenuCheckboxItemProps) {
  return (
    <MenuCheckboxItemAdapter slot="context-menu-checkbox-item" {...props} />
  );
}

interface ContextMenuRadioItemProps
  extends Omit<MenuRadioItemAdapterProps, "slot"> {}

function ContextMenuRadioItem(props: ContextMenuRadioItemProps) {
  return <MenuRadioItemAdapter slot="context-menu-radio-item" {...props} />;
}

interface ContextMenuLabelProps extends Omit<MenuLabelAdapterProps, "slot"> {}

function ContextMenuLabel(props: ContextMenuLabelProps) {
  return <MenuLabelAdapter slot="context-menu-label" {...props} />;
}

interface ContextMenuSeparatorProps
  extends Omit<MenuSeparatorAdapterProps, "slot"> {}

function ContextMenuSeparator(props: ContextMenuSeparatorProps) {
  return <MenuSeparatorAdapter slot="context-menu-separator" {...props} />;
}

interface ContextMenuShortcutProps
  extends Omit<MenuShortcutAdapterProps, "slot"> {}

function ContextMenuShortcut(props: ContextMenuShortcutProps) {
  return <MenuShortcutAdapter slot="context-menu-shortcut" {...props} />;
}

interface ContextMenuGroupProps extends Omit<MenuGroupAdapterProps, "slot"> {}

function ContextMenuGroup(props: ContextMenuGroupProps) {
  return <MenuGroupAdapter slot="context-menu-group" {...props} />;
}

function ContextMenuSub(props: MenuSubAdapterProps) {
  return <MenuSubAdapter {...props} />;
}

interface ContextMenuSubContentProps
  extends Omit<MenuContentAdapterProps, "slot" | "surface"> {}

function ContextMenuSubContent({
  className,
  ...props
}: ContextMenuSubContentProps) {
  return (
    <MenuSubContentAdapter
      slot="context-menu-sub-content"
      surface="context"
      className={className ?? "shadow-lg"}
      {...props}
    />
  );
}

interface ContextMenuSubTriggerProps
  extends Omit<MenuSubTriggerAdapterProps, "slot"> {}

function ContextMenuSubTrigger(props: ContextMenuSubTriggerProps) {
  return (
    <MenuSubTriggerAdapter slot="context-menu-sub-trigger" {...props} />
  );
}

interface ContextMenuRadioGroupProps
  extends Omit<MenuRadioGroupAdapterProps, "slot"> {}

function ContextMenuRadioGroup(props: ContextMenuRadioGroupProps) {
  return (
    <MenuRadioGroupAdapter slot="context-menu-radio-group" {...props} />
  );
}

export {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuCheckboxItem,
  ContextMenuRadioItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuGroup,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuRadioGroup,
  createMenuController,
};
