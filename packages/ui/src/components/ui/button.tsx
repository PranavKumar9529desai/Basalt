import { Button as ButtonPrimitive } from "@ui-sdk/react/button";
import { cn } from "@workspace/ui/lib/utils";
import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";

const buttonVariants = cva(
  "focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive dark:aria-invalid:border-destructive/50 rounded-[5px] border border-transparent bg-clip-padding sat-type-body font-normal focus-visible:ring-[length:var(--sat-focus-width)] aria-invalid:ring-3 [&_svg:not([class*='size-'])]:size-4 inline-flex items-center justify-center whitespace-nowrap transition-all disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none shrink-0 [&_svg]:shrink-0 outline-hidden group/button select-none",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground [a]:hover:bg-primary/80",
        outline:
          "border-border bg-background hover:bg-muted hover:text-foreground dark:bg-input/30 dark:border-input dark:hover:bg-input/50 aria-expanded:bg-muted aria-expanded:text-foreground",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-secondary/80 aria-expanded:bg-secondary aria-expanded:text-secondary-foreground",
        ghost:
          "hover:bg-muted hover:text-foreground dark:hover:bg-muted/50 aria-expanded:bg-muted aria-expanded:text-foreground",
        destructive:
          "bg-destructive/10 hover:bg-destructive/20 focus-visible:ring-destructive/20 dark:focus-visible:ring-destructive/40 dark:bg-destructive/20 text-destructive focus-visible:border-destructive/40 dark:hover:bg-destructive/30",
        link: "text-primary underline-offset-4 hover:underline",
        "sat-primary":
          "bg-[var(--sat-accent-primary)] text-[var(--sat-text-inverse)] hover:opacity-90",
        "sat-ghost":
          "text-[var(--sat-text-secondary)] hover:text-[var(--sat-text-primary)] hover:bg-transparent",
        "sat-destructive":
          "bg-[var(--sat-state-danger)] text-[var(--sat-text-inverse)] hover:opacity-90",
      },
      size: {
        default:
          "h-[30px] gap-1.5 px-3 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        xs: "h-6 gap-1 rounded-[min(var(--radius-md),10px)] px-2 sat-type-compact in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-7 gap-1 rounded-[min(var(--radius-md),12px)] px-2.5 sat-type-body in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-9 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3",
        icon: "size-8",
        "icon-xs":
          "size-6 rounded-[min(var(--radius-md),10px)] in-data-[slot=button-group]:rounded-lg [&_svg:not([class*='size-'])]:size-3",
        "icon-sm":
          "size-7 rounded-[min(var(--radius-md),12px)] in-data-[slot=button-group]:rounded-lg",
        "icon-lg": "size-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonStateProps {
  disabled: boolean;
  pending: boolean;
  error: unknown;
}

type PartRender<State> =
  | React.ReactElement
  | ((props: Record<string, unknown>, state: State) => React.ReactElement);

type ButtonNativeProps = Omit<
  React.ButtonHTMLAttributes<HTMLButtonElement>,
  "onClick"
> & {
  ref?: React.Ref<HTMLButtonElement>;
  onClick?: (event: React.MouseEvent<HTMLElement>) => void;
  render?: PartRender<ButtonStateProps>;
  focusableWhenDisabled?: boolean;
  pendingAnnouncement?: string;
};

export type ButtonProps = ButtonNativeProps &
  VariantProps<typeof buttonVariants>;

export type UnstyledButtonProps = ButtonNativeProps;

function Button({
  className,
  variant = "default",
  size = "default",
  onClick,
  ref,
  ...props
}: ButtonProps) {
  return (
    <ButtonPrimitive
      data-slot="button"
      ref={ref}
      className={cn(buttonVariants({ variant, size, className }))}
      onClick={
        onClick
          ? (event) => onClick(event as React.MouseEvent<HTMLButtonElement>)
          : undefined
      }
      {...props}
    />
  );
}

/**
 * Interactive button primitive without icon-button chrome (`[&_svg]` sizing,
 * `inline-flex`, `whitespace-nowrap`, or padding). Use for rich clickable
 * containers such as cards that embed SVGs, previews, or multi-line layouts.
 */
function UnstyledButton({
  className,
  type = "button",
  onClick,
  ref,
  render,
  children,
  ...props
}: UnstyledButtonProps) {
  return (
    <ButtonPrimitive
      data-slot="unstyled-button"
      ref={ref}
      type={type}
      render={
        render ?? <button data-slot="unstyled-button">{children}</button>
      }
      className={cn(
        "outline-hidden select-none focus-visible:ring-[length:var(--sat-focus-width)] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50",
        className,
      )}
      onClick={
        onClick
          ? (event) => onClick(event as React.MouseEvent<HTMLButtonElement>)
          : undefined
      }
      {...props}
    >
      {children}
    </ButtonPrimitive>
  );
}

export { Button, UnstyledButton, buttonVariants };
