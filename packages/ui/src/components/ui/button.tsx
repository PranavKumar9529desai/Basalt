// Pure non-React compatibility surface. Legacy React component removed (Stage 4).
import { cn } from "@workspace/ui/lib/utils";
import { cva } from "class-variance-authority";

const buttonVariants = cva(
  "focus-visible:border-[var(--sat-accent-primary)] focus-visible:ring-[var(--sat-control-focus-ring)]/50 aria-invalid:ring-[var(--sat-state-danger)]/20 aria-invalid:border-[var(--sat-state-danger)] rounded-[6px] border border-transparent bg-clip-padding sat-type-body font-normal focus-visible:ring-[length:var(--sat-focus-width)] aria-invalid:ring-3 [&_svg:not([class*='size-'])]:size-4 inline-flex items-center justify-center whitespace-nowrap transition-all disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none shrink-0 [&_svg]:shrink-0 outline-hidden group/button select-none",
  {
    variants: {
      variant: {
        default:
          "bg-[var(--sat-accent-fill)] text-[var(--sat-text-on-accent)] hover:brightness-110 active:brightness-95",
        outline:
          "border-[var(--sat-layout-border)] bg-transparent text-[var(--sat-text-primary)] hover:bg-[var(--sat-wash-hover)] aria-expanded:bg-[var(--sat-wash-active)]",
        secondary:
          "bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-4)] aria-expanded:bg-[var(--sat-surface-4)]",
        ghost:
          "text-[var(--sat-text-secondary)] hover:text-[var(--sat-text-primary)] hover:bg-[var(--sat-wash-hover)]",
        destructive:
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

export type ButtonProps = Record<string, unknown> & {
  variant?: "default" | "outline" | "secondary" | "ghost" | "destructive";
  size?: "default" | "xs" | "sm" | "lg" | "icon" | "icon-xs" | "icon-sm" | "icon-lg";
  className?: string;
};
export type UnstyledButtonProps = Record<string, unknown> & { className?: string };

export function Button(_props: ButtonProps): null { return null; }
export function UnstyledButton(_props: UnstyledButtonProps): null { return null; }

export { buttonVariants };

void cn;
