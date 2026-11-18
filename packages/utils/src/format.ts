/**
 * Format a byte count into a human-readable string (B / KB / MB).
 */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface FormatTimestampOptions {
  /** Optional reference date for 'Today' / 'Yesterday' comparison (defaults to new Date()). */
  referenceDate?: Date;
  /** Whether to include seconds in the time portion (defaults to false). */
  includeSeconds?: boolean;
  /** Fallback string if timestamp is 0 or nullish (defaults to "Never"). */
  fallback?: string;
}

/**
 * Format a unix timestamp (milliseconds or seconds) into a human-readable relative time string.
 * E.g. "Today at 03:45 PM", "Yesterday at 11:20 AM", or "Sep 7, 2026 • 03:45 PM".
 */
export function formatRelativeTimestamp(
  timestamp: number | Date | null | undefined,
  options: FormatTimestampOptions = {},
): string {
  if (!timestamp) return options.fallback ?? "Never";

  const rawMs = typeof timestamp === "number"
    ? (timestamp < 1e11 ? timestamp * 1000 : timestamp)
    : timestamp.getTime();

  const d = new Date(rawMs);
  const ref = options.referenceDate ?? new Date();

  const timeStr = d.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    ...(options.includeSeconds ? { second: "2-digit" } : {}),
  });

  if (d.toDateString() === ref.toDateString()) {
    return `Today at ${timeStr}`;
  }

  const yesterday = new Date(ref);
  yesterday.setDate(yesterday.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) {
    return `Yesterday at ${timeStr}`;
  }

  const isSameYear = d.getFullYear() === ref.getFullYear();
  const dateStr = d.toLocaleDateString([], {
    month: "short",
    day: "numeric",
    ...(isSameYear ? {} : { year: "numeric" }),
  });

  return `${dateStr} • ${timeStr}`;
}

/**
 * Format a unix timestamp (milliseconds or seconds) as an absolute date.
 * E.g. "Wed, Nov 18, 2026, 6:54 PM" — keeps a timeline readable across days
 * instead of collapsing to "Today".
 */
export function formatAbsoluteTimestamp(
  timestamp: number | Date | null | undefined,
  options: { fallback?: string } = {},
): string {
  if (!timestamp) return options.fallback ?? "Never";

  const rawMs = typeof timestamp === "number"
    ? (timestamp < 1e11 ? timestamp * 1000 : timestamp)
    : timestamp.getTime();

  return new Date(rawMs).toLocaleString([], {
    weekday: "short",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
