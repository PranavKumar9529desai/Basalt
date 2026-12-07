import { Select as SelectPrimitive } from "@base-ui/react/select";
import { cn } from "@workspace/ui/lib/utils";

/**
 * Select — shadcn-style wrapper over @base-ui/react/select with the
 * --sat theme tokens baked in (ADR-001/003). Compound API mirrors the
 * base-ui parts (`<Select.Root>`, `<Select.Trigger>`, …) so callers no
 * longer hand-roll the trigger/popup/item markup (previously duplicated
 * in settings, graph controls, and the task modal).
 */

function SelectRoot<Value, Multiple extends boolean | undefined = false>(
  props: SelectPrimitive.Root.Props<Value, Multiple>,
) {
  return <SelectPrimitive.Root data-slot="select-root" {...props} />;
}

function SelectTrigger({
  className,
  children,
  ...props
}: SelectPrimitive.Trigger.Props) {
  return (
    <SelectPrimitive.Trigger
      data-slot="select-trigger"
      className={cn(
        "flex h-[30px] min-w-0 cursor-pointer items-center justify-between gap-2 rounded-[5px] border-0 bg-[var(--sat-surface-3)] px-2 sat-type-body text-[var(--sat-text-primary)] outline-hidden transition-colors hover:bg-[var(--sat-surface-4)] focus:ring-[length:var(--sat-focus-width)] focus:ring-[var(--sat-control-focus-ring)] data-[disabled]:pointer-events-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50",
        className,
      )}
      {...props}
    >
      {children}
    </SelectPrimitive.Trigger>
  );
}

function SelectValue(props: SelectPrimitive.Value.Props) {
  return <SelectPrimitive.Value data-slot="select-value" {...props} />;
}

function SelectIcon({
  className,
  children,
  ...props
}: SelectPrimitive.Icon.Props) {
  return (
    <SelectPrimitive.Icon
      data-slot="select-icon"
      className={cn("shrink-0 text-[var(--sat-text-muted)]", className)}
      {...props}
    >
      {children}
    </SelectPrimitive.Icon>
  );
}

function SelectPortal(props: SelectPrimitive.Portal.Props) {
  return <SelectPrimitive.Portal data-slot="select-portal" {...props} />;
}

const DEFAULT_COLLISION_PADDING = 12;

function SelectPositioner({
  className,
  collisionPadding = DEFAULT_COLLISION_PADDING,
  ...props
}: SelectPrimitive.Positioner.Props) {
  return (
    <SelectPrimitive.Positioner
      data-slot="select-positioner"
      collisionPadding={collisionPadding}
      className={cn("isolate z-50", className)}
      {...props}
    />
  );
}

function SelectPopup({
  className,
  children,
  ...props
}: SelectPrimitive.Popup.Props) {
  return (
    <SelectPrimitive.Popup
      data-slot="select-popup"
      className={cn(
        "z-50 max-h-[min(var(--available-height),calc(100vh-1.5rem))] min-w-[160px] max-w-[calc(100vw-1.5rem)] overflow-x-hidden overflow-y-auto overscroll-contain rounded-md border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] p-1 shadow-2xl",
        className,
      )}
      {...props}
    >
      {children}
    </SelectPrimitive.Popup>
  );
}

function SelectContent({
  className,
  align = "start",
  alignOffset,
  side,
  sideOffset = 4,
  collisionPadding = DEFAULT_COLLISION_PADDING,
  anchor,
  children,
  ...props
}: SelectPrimitive.Popup.Props &
  Pick<
    SelectPrimitive.Positioner.Props,
    "align" | "alignOffset" | "side" | "sideOffset" | "collisionPadding" | "anchor"
  >) {
  return (
    <SelectPortal>
      <SelectPositioner
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        anchor={anchor}
      >
        <SelectPopup className={className} {...props}>
          {children}
        </SelectPopup>
      </SelectPositioner>
    </SelectPortal>
  );
}

function SelectList({ className, ...props }: SelectPrimitive.List.Props) {
  return (
    <SelectPrimitive.List
      data-slot="select-list"
      className={cn(className)}
      {...props}
    />
  );
}

function SelectItem({ className, ...props }: SelectPrimitive.Item.Props) {
  return (
    <SelectPrimitive.Item
      data-slot="select-item"
      className={cn(
        "flex cursor-pointer items-center justify-between gap-2 rounded-xs px-2 py-1.5 sat-type-compact text-[var(--sat-text-secondary)] outline-hidden select-none data-[highlighted]:bg-[var(--sat-surface-3)] data-[highlighted]:text-[var(--sat-text-primary)] data-[selected]:text-[var(--sat-accent-primary)]",
        className,
      )}
      {...props}
    />
  );
}

function SelectItemText(props: SelectPrimitive.ItemText.Props) {
  return <SelectPrimitive.ItemText data-slot="select-item-text" {...props} />;
}

function SelectItemIndicator({
  className,
  children,
  ...props
}: SelectPrimitive.ItemIndicator.Props) {
  return (
    <SelectPrimitive.ItemIndicator
      data-slot="select-item-indicator"
      className={cn("shrink-0", className)}
      {...props}
    >
      {children}
    </SelectPrimitive.ItemIndicator>
  );
}

/** Compound namespace — mirrors `Select.Root` … base-ui usage at a glance. */
const Select = {
  Root: SelectRoot,
  Trigger: SelectTrigger,
  Value: SelectValue,
  Icon: SelectIcon,
  Portal: SelectPortal,
  Positioner: SelectPositioner,
  Popup: SelectPopup,
  Content: SelectContent,
  List: SelectList,
  Item: SelectItem,
  ItemText: SelectItemText,
  ItemIndicator: SelectItemIndicator,
};

export {
  Select,
  SelectRoot,
  SelectTrigger,
  SelectValue,
  SelectIcon,
  SelectPortal,
  SelectPositioner,
  SelectPopup,
  SelectContent,
  SelectList,
  SelectItem,
  SelectItemText,
  SelectItemIndicator,
};
