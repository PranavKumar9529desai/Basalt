import { cn } from "@workspace/ui/lib/utils";

/**
 * Ring spinner. Three call sites hand-rolled this `border-2` + `animate-spin`
 * circle with identical geometry but slightly different track colours; the tones
 * still come from the caller so each surface keeps its own palette
 * (`--sat-text-muted`/`--sat-accent-primary`, `muted-foreground`/`primary`, …).
 *
 * The ring is drawn with borders, so `inline-block` is required for the box to
 * have dimensions outside a flex context.
 */
const SIZES = {
  sm: "h-3 w-3",
  md: "h-3.5 w-3.5",
  lg: "h-4 w-4",
} as const;

export interface SpinnerProps {
  size?: keyof typeof SIZES;
  /** Track + indicator border colours, e.g. `border-muted-foreground border-t-primary`. */
  className?: string;
  /** Accessible label. Omit for decorative spinners (next to their own text). */
  label?: string;
}

export function Spinner({ size = "lg", className, label }: SpinnerProps) {
  return (
    <span
      role={label ? "status" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn(
        "inline-block shrink-0 animate-spin rounded-full border-2",
        SIZES[size],
        className,
      )}
    />
  );
}
