import type { ThemeMeta } from "@workspace/theme/manifest";
import { useEffect, useEffectEvent } from "react";

export interface UseThemePickerNavigationOptions {
  /** Full list of themes in the carousel. */
  themes: ThemeMeta[];
  /** Currently selected index in the themes array. */
  activeIndex: number;
  /** Callback to change active index. */
  onSelectIndex: (index: number) => void;
  /** Callback to commit the currently selected theme. */
  onConfirm?: () => void;
  /** Callback to cancel / revert and close. */
  onCancel?: () => void;
  /** Whether keyboard listening is active (default true). */
  enabled?: boolean;
  /** Whether arrow navigation wraps around ends (default true). */
  wrap?: boolean;
}

/**
 * useThemePickerNavigation — Keyboard & gesture input engine for the Theme Carousel (T4).
 *
 * Supports:
 * - ArrowLeft / h: previous theme (with wrap)
 * - ArrowRight / l: next theme (with wrap)
 * - Single letter key (a-z): cycle to next theme starting with that character
 * - Enter / Space: confirm selection
 * - Escape: cancel / revert
 */
export function useThemePickerNavigation({
  themes,
  activeIndex,
  onSelectIndex,
  onConfirm,
  onCancel,
  enabled = true,
  wrap = true,
}: UseThemePickerNavigationOptions): {
  handleKeyDown: (e: KeyboardEvent | React.KeyboardEvent) => void;
} {
  const onKeyDown = useEffectEvent((e: KeyboardEvent | React.KeyboardEvent) => {
    if (!enabled || themes.length === 0) return;

    const count = themes.length;

    // Arrow navigation
    if (e.key === "ArrowLeft" || e.key === "h") {
      e.preventDefault();
      e.stopPropagation();
      const nextIndex = wrap
        ? (activeIndex - 1 + count) % count
        : Math.max(0, activeIndex - 1);
      onSelectIndex(nextIndex);
      return;
    }

    if (e.key === "ArrowRight" || e.key === "l") {
      e.preventDefault();
      e.stopPropagation();
      const nextIndex = wrap
        ? (activeIndex + 1) % count
        : Math.min(count - 1, activeIndex + 1);
      onSelectIndex(nextIndex);
      return;
    }

    // Confirm
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      e.stopPropagation();
      onConfirm?.();
      return;
    }

    // Cancel
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onCancel?.();
      return;
    }

    // Single character jump (A-Z)
    if (
      e.key.length === 1 &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      /^[a-zA-Z]$/.test(e.key)
    ) {
      const char = e.key.toLowerCase();

      // Search starting after the current active index, wrapping around
      for (let offset = 1; offset <= count; offset++) {
        const candidateIndex = (activeIndex + offset) % count;
        const candidate = themes[candidateIndex];
        const labelMatch = candidate?.label.toLowerCase().startsWith(char);
        const idMatch = candidate?.id.toLowerCase().startsWith(char);

        if (labelMatch || idMatch) {
          e.preventDefault();
          e.stopPropagation();
          onSelectIndex(candidateIndex);
          return;
        }
      }
    }
  });

  useEffect(() => {
    if (!enabled) return;

    const listener = (e: KeyboardEvent) => onKeyDown(e);
    window.addEventListener("keydown", listener, { capture: true });
    return () => {
      window.removeEventListener("keydown", listener, { capture: true });
    };
  }, [enabled]);

  return { handleKeyDown: onKeyDown };
}
