import {
  Tabs as TabsPrimitive,
  TabsIndicator as TabsIndicatorPrimitive,
  TabsList as TabsListPrimitive,
  TabsPanel as TabsPanelPrimitive,
  TabsTab as TabsTabPrimitive,
  createTabsController,
  type TabsController,
  type TabsValueChangeReason,
} from "@ui-sdk/react/tabs";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@workspace/ui/lib/utils";
import type * as React from "react";
import type { ChangeDetails, PartRender } from "./popup-placement";

export type { TabsValueChangeReason };

export interface TabsStateProps {
  value: string | null;
  orientation: "horizontal" | "vertical";
  direction: "none" | "left" | "right" | "up" | "down";
}

export interface TabsProps<T extends string = string>
  extends Omit<
    React.HTMLAttributes<HTMLDivElement>,
    "defaultValue" | "onChange"
  > {
  value?: T | null;
  defaultValue?: T | null;
  // Swallowed at the seam: the vendor's null has no user gesture here (§6.7).
  onValueChange?: (value: T, details: ChangeDetails<TabsValueChangeReason>) => void;
  controller?: TabsController<T>;
  orientation?: "horizontal" | "vertical";
  activation?: "automatic" | "manual";
  loop?: boolean;
  render?: PartRender<TabsStateProps>;
  children?: React.ReactNode;
}

function Tabs<T extends string = string>({
  className,
  orientation = "horizontal",
  onValueChange,
  controller,
  render,
  children,
  ...props
}: TabsProps<T>) {
  return (
    <TabsPrimitive
      data-slot="tabs"
      orientation={orientation}
      controller={controller}
      render={render}
      onValueChange={
        onValueChange
          ? (next, details) => {
              if (next !== null) onValueChange(next as T, details);
            }
          : undefined
      }
      className={cn(
        "group/tabs flex gap-2 data-[orientation=horizontal]:flex-col",
        className,
      )}
      {...props}
    >
      {children}
    </TabsPrimitive>
  );
}

const tabsListVariants = cva(
  "group/tabs-list relative inline-flex w-fit items-center justify-center rounded-lg p-[3px] text-[var(--sat-text-muted)] group-data-[orientation=horizontal]/tabs:h-8 group-data-[orientation=vertical]/tabs:h-fit group-data-[orientation=vertical]/tabs:flex-col data-[variant=line]:rounded-none",
  {
    variants: {
      variant: {
        default: "bg-[var(--sat-surface-3)]",
        line: "gap-1 bg-transparent",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export interface TabsListStateProps {
  orientation: "horizontal" | "vertical";
}

export interface TabsListProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "onChange">,
    VariantProps<typeof tabsListVariants> {
  render?: PartRender<TabsListStateProps>;
  children?: React.ReactNode;
}

function TabsList({
  className,
  variant = "default",
  render,
  ...props
}: TabsListProps) {
  return (
    <TabsListPrimitive
      data-slot="tabs-list"
      data-variant={variant}
      render={render}
      className={cn(tabsListVariants({ variant }), className)}
      {...props}
    />
  );
}


export interface TabsIndicatorStateProps {
  orientation: "horizontal" | "vertical";
  direction: "none" | "left" | "right" | "up" | "down";
}

export interface TabsIndicatorProps
  extends React.HTMLAttributes<HTMLSpanElement> {
  render?: PartRender<TabsIndicatorStateProps>;
}

/**
 * Marks the selected tab from the vendor --active-tab-* variables. Place it
 * inside TabsList; the list is already relative. Hidden until measured.
 */
function TabsIndicator({ className, render, ...props }: TabsIndicatorProps) {
  return (
    <TabsIndicatorPrimitive
      render={render}
      className={cn(
        "pointer-events-none absolute top-(--active-tab-top) left-(--active-tab-left) h-(--active-tab-height) w-(--active-tab-width) rounded-md bg-[var(--sat-surface-1)] opacity-0 shadow-sm transition-[top,left,width,height] duration-200 data-[visible]:opacity-100 motion-reduce:transition-none",
        className,
      )}
      {...props}
    />
  );
}

export interface TabsTriggerStateProps {
  selected: boolean;
  disabled: boolean;
}

export interface TabsTriggerProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "value"> {
  value: string;
  render?: PartRender<TabsTriggerStateProps>;
  children?: React.ReactNode;
}

function TabsTrigger({ className, render, ...props }: TabsTriggerProps) {
  return (
    <TabsTabPrimitive
      render={render}
      className={cn(
        "relative inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center gap-1.5 rounded-md border border-transparent px-1.5 py-0.5 sat-type-body font-medium whitespace-nowrap text-[var(--sat-text-muted)] transition-all group-data-[orientation=vertical]/tabs:w-full group-data-[orientation=vertical]/tabs:justify-start hover:text-[var(--sat-text-primary)] focus-visible:border-[var(--sat-accent-primary)] focus-visible:ring-[3px] focus-visible:ring-[var(--sat-control-focus-ring)]/50 focus-visible:outline-1 focus-visible:outline-[var(--sat-accent-primary)] disabled:pointer-events-none disabled:opacity-50 has-data-[icon=inline-end]:pr-1 has-data-[icon=inline-start]:pl-1 aria-disabled:pointer-events-none aria-disabled:opacity-50 group-data-[variant=default]/tabs-list:data-[selected]:shadow-sm group-data-[variant=line]/tabs-list:data-[selected]:shadow-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        "group-data-[variant=line]/tabs-list:bg-transparent group-data-[variant=line]/tabs-list:data-[selected]:bg-transparent",
        "data-[selected]:bg-[var(--sat-surface-1)] data-[selected]:text-[var(--sat-text-primary)]",
        "after:absolute after:bg-[var(--sat-text-primary)] after:opacity-0 after:transition-opacity group-data-[orientation=horizontal]/tabs:after:inset-x-0 group-data-[orientation=horizontal]/tabs:after:bottom-[-5px] group-data-[orientation=horizontal]/tabs:after:h-0.5 group-data-[orientation=vertical]/tabs:after:inset-y-0 group-data-[orientation=vertical]/tabs:after:-right-1 group-data-[orientation=vertical]/tabs:after:w-0.5 group-data-[variant=line]/tabs-list:data-[selected]:after:opacity-100",
        className,
      )}
      {...props}
    />
  );
}

export interface TabsContentStateProps {
  selected: boolean;
}

export interface TabsContentProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "onChange"> {
  value: string;
  keepMounted?: boolean;
  render?: PartRender<TabsContentStateProps>;
  children?: React.ReactNode;
}

function TabsContent({
  className,
  value,
  keepMounted,
  render,
  ...props
}: TabsContentProps) {
  return (
    <TabsPanelPrimitive
      value={value}
      keepMounted={keepMounted}
      render={render}
      className={cn("flex-1 sat-type-body outline-hidden", className)}
      {...props}
    />
  );
}

export {
  Tabs,
  TabsIndicator,
  TabsList,
  TabsTrigger,
  TabsContent,
  tabsListVariants,
  createTabsController,
};
