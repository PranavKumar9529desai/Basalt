export function ChevronRight({ className }: { className?: string }) {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M4 2.5 L7.5 6 L4 9.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function FolderIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M1.5 4.5A1 1 0 0 1 2.5 3.5H6L7.5 5.5H13.5A1 1 0 0 1 14.5 6.5V12.5A1 1 0 0 1 13.5 13.5H2.5A1 1 0 0 1 1.5 12.5V4.5Z"
        stroke="var(--sat-text-muted)"
        strokeWidth="1.2"
        fill="none"
      />
    </svg>
  );
}

export function FileIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 14 14"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect
        x="2"
        y="1"
        width="10"
        height="12"
        rx="1.5"
        stroke="var(--sat-text-muted)"
        strokeWidth="1.0"
      />
      <line
        x1="4.5"
        y1="5"
        x2="9.5"
        y2="5"
        stroke="var(--sat-text-muted)"
        strokeWidth="0.75"
        strokeLinecap="round"
      />
      <line
        x1="4.5"
        y1="7.5"
        x2="9.5"
        y2="7.5"
        stroke="var(--sat-text-muted)"
        strokeWidth="0.75"
        strokeLinecap="round"
      />
      <line
        x1="4.5"
        y1="10"
        x2="7.5"
        y2="10"
        stroke="var(--sat-text-muted)"
        strokeWidth="0.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function CanvasIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect
        x="1.5"
        y="1.5"
        width="5"
        height="5"
        rx="1"
        stroke="var(--sat-accent-primary, #6366f1)"
        strokeWidth="1.2"
      />
      <rect
        x="9.5"
        y="1.5"
        width="5"
        height="5"
        rx="1"
        stroke="var(--sat-accent-primary, #6366f1)"
        strokeWidth="1.2"
      />
      <rect
        x="5.5"
        y="9.5"
        width="5"
        height="5"
        rx="1"
        stroke="var(--sat-accent-primary, #6366f1)"
        strokeWidth="1.2"
      />
    </svg>
  );
}

export function DrawingIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M11.5 2.5a1.414 1.414 0 0 1 2 2L4.5 13.5l-3 1 1-3L11.5 2.5z"
        stroke="var(--sat-accent-primary, #6366f1)"
        strokeWidth="1.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
