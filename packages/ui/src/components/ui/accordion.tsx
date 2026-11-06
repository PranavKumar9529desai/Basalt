import { Accordion } from "@base-ui/react/accordion";
import { cn } from "@workspace/ui/lib/utils";
import type * as React from "react";

function AccordionRoot({
  className,
  ...props
}: React.ComponentProps<typeof Accordion.Root>) {
  return (
    <Accordion.Root
      className={cn("flex flex-col gap-0", className)}
      {...props}
    />
  );
}

function AccordionItem({
  className,
  ...props
}: React.ComponentProps<typeof Accordion.Item>) {
  return (
    <Accordion.Item
      className={cn(
        "border-b border-[var(--sat-layout-border)] last:border-b-0",
        className,
      )}
      {...props}
    />
  );
}

function AccordionHeader({
  className,
  ...props
}: React.ComponentProps<typeof Accordion.Header>) {
  return (
    <Accordion.Header className={cn("flex", className)} {...props} />
  );
}

function AccordionTrigger({
  className,
  children,
  ...props
}: React.ComponentProps<typeof Accordion.Trigger>) {
  return (
    <Accordion.Trigger
      className={cn(
        "flex flex-1 items-center justify-between gap-2 px-3 py-2.5 sat-type-compact font-medium",
        "text-[var(--sat-text-secondary)] hover:text-[var(--sat-text-primary)]",
        "transition-colors outline-none cursor-pointer",
        "focus-visible:ring-2 focus-visible:ring-[var(--sat-accent-primary)]",
        "[data-panel-open]:text-[var(--sat-text-primary)]",
        "[&>svg]:size-3 [&>svg]:transition-transform [data-panel-open]>svg:rotate-180",
        className,
      )}
      {...props}
    >
      {children}
      <svg
        width="12"
        height="12"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="m6 9 6 6 6-6" />
      </svg>
    </Accordion.Trigger>
  );
}

function AccordionPanel({
  className,
  ...props
}: React.ComponentProps<typeof Accordion.Panel>) {
  return (
    <Accordion.Panel
      className={cn("overflow-hidden px-3 pt-1 pb-3", className)}
      {...props}
    />
  );
}

export { AccordionRoot, AccordionItem, AccordionHeader, AccordionTrigger, AccordionPanel };
