import type { ThemeMeta } from "@workspace/theme/manifest";
import { useCallback, useEffect, useRef } from "react";

export interface UseThemePickerNavigationOptions {
  /** Full list of themes in the carousel. */
  themes: ThemeMeta[];
  /** Currently selected index in the themes array. */
  activeIndex: number;
  /** Callback to change active index. */
  onSelectIndex: (index: number) => void;
  /** Callback to commit the currently selected theme. */
  onConfirm?: (origin?: { x: number; y: number }) => void;
  /** Callback to cancel / revert and close. */
  onCancel?: () => void;
  /** Whether keyboard listening is active (default true). */
  enabled?: boolean;
  /** Whether arrow navigation wraps around ends (default true). */
  wrap?: boolean;
}

/**
 * Held-key floor. OS auto-repeat fires every ~30ms, which restarts the card
 * transitions before they finish and piles mount work on top of them. Manual
 * taps (`repeat: false`) are never throttled — a deliberate second tap is
 * already slower than this floor.
 */
export const REPEAT_STEP_INTERVAL_MS = 120;

/**
 * useThemePickerNavigation — Keyboard & gesture input engine for the Theme Carousel (T4).
 *
 * Supports:
 * - ArrowLeft / h: previous theme (with wrap)
 * - ArrowRight / l: next theme (with wrap)
 * - Single letter key (a-z): cycle to next theme starting with that character
 * - Enter / Space: confirm selection
 * - Escape: cancel / revert
 *
 * Arrow steps coming from key auto-repeat are paced to one per
 * REPEAT_STEP_INTERVAL_MS so a held key browses at a readable cadence instead
 * of queueing transitions faster than they can finish.
 */
export function useThemePickerNavigation({
  themes,
  activeIndex,
  onSelectIndex,
  onConfirm,
  onCancel,
  enabled = true,
  wrap = true,
}: UseThemePickerNavigationOptions): void {
  const lastStepAtRef = useRef(0);
  const optionsRef = useRef({
    themes,
    activeIndex,
    onSelectIndex,
    onConfirm,
    onCancel,
    enabled,
    wrap,
  });
  optionsRef.current = {
    themes,
    activeIndex,
    onSelectIndex,
    onConfirm,
    onCancel,
    enabled,
    wrap,
  };

  const onKeyDown = useCallback((e: KeyboardEvent | React.KeyboardEvent) => {
    const {
      themes: currentThemes,
      activeIndex: currentActiveIndex,
      onSelectIndex: handleSelect,
      onConfirm: handleConfirm,
      onCancel: handleCancel,
      enabled: isEnabled,
      wrap: shouldWrap,
    } = optionsRef.current;

    if (!isEnabled || currentThemes.length === 0) return;

    const count = currentThemes.length;

    /** Pace held-key auto-repeat (deliberate `repeat: false` taps always pass);
     *  consumes the slot when it admits — hence the mutating name. */
    const admitStep = () => {
      const now = performance.now();
      if (e.repeat && now - lastStepAtRef.current < REPEAT_STEP_INTERVAL_MS) {
        return false;
      }
      lastStepAtRef.current = now;
      return true;
    };

    // Arrow navigation
    if (e.key === "ArrowLeft" || e.key === "h") {
      // Swallow the key either way so the page never scrolls behind the modal.
      e.preventDefault();
      e.stopPropagation();
      if (!admitStep()) return;
      const nextIndex = shouldWrap
        ? (currentActiveIndex - 1 + count) % count
        : Math.max(0, currentActiveIndex - 1);
      handleSelect(nextIndex);
      return;
    }

    if (e.key === "ArrowRight" || e.key === "l") {
      e.preventDefault();
      e.stopPropagation();
      if (!admitStep()) return;
      const nextIndex = shouldWrap
        ? (currentActiveIndex + 1) % count
        : Math.min(count - 1, currentActiveIndex + 1);
      handleSelect(nextIndex);
      return;
    }

    // Confirm
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      e.stopPropagation();
      const origin =
        typeof window !== "undefined"
          ? {
              x: Math.round(window.innerWidth / 2),
              y: Math.round(window.innerHeight / 2),
            }
          : undefined;
      handleConfirm?.(origin);
      return;
    }

    // Cancel
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      handleCancel?.();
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
        const candidateIndex = (currentActiveIndex + offset) % count;
        const candidate = currentThemes[candidateIndex];
        const labelMatch = candidate?.label.toLowerCase().startsWith(char);
        const idMatch = candidate?.id.toLowerCase().startsWith(char);

        if (labelMatch || idMatch) {
          e.preventDefault();
          e.stopPropagation();
          handleSelect(candidateIndex);
          return;
        }
      }
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;

    const listener = (e: KeyboardEvent) => onKeyDown(e);
    window.addEventListener("keydown", listener, { capture: true });
    return () => {
      window.removeEventListener("keydown", listener, { capture: true });
    };
  }, [enabled, onKeyDown]);
}
