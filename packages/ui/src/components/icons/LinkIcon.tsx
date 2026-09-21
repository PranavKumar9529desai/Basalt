import { cn } from "@workspace/ui/lib/utils";

export interface LinkIconProps {
  size?: number;
  className?: string;
}

/**
 * The link-chain "backlinks" glyph — pixel-identical to Obsidian's
 * `lucide-link-2` icon (right dock backlinks pane header and empty state).
 * Vendored from Lucide (ISC license).
 */
export function LinkIcon({ size = 16, className }: LinkIconProps) {
  return (
    <svg
      aria-hidden="true"
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("shrink-0", className)}
    >
      <path d="M9 17H7A5 5 0 0 1 7 7h2" />
      <path d="M15 7h2a5 5 0 1 1 0 10h-2" />
    </svg>
  );
}
