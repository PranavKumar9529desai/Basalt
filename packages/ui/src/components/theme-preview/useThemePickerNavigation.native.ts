import type { ThemeMeta } from "@workspace/theme/manifest";

export interface ThemePickerNavigationOptions {
  themes: readonly ThemeMeta[];
  activeIndex: number;
  onSelectIndex: (index: number) => void;
  onConfirm?: (origin?: { x: number; y: number }) => void;
  onCancel?: () => void;
  enabled?: boolean;
  wrap?: boolean;
}

export interface ThemePickerNavigationHandle {
  update(next: Partial<ThemePickerNavigationOptions>): void;
  destroy(): void;
}

export const REPEAT_STEP_INTERVAL_MS = 120;

/**
 * Native keyboard engine for the theme carousel: capture-phase window
 * listener with auto-repeat pacing, arrow/letter navigation, confirm/cancel.
 */
export function createThemePickerNavigation(
  initial: ThemePickerNavigationOptions,
): ThemePickerNavigationHandle {
  let current: ThemePickerNavigationOptions = {
    ...initial,
    themes: [...initial.themes],
  };
  let lastStepAt = 0;
  let destroyed = false;

  const onKeyDown = (event: KeyboardEvent): void => {
    if (destroyed) return;
    const {
      themes,
      activeIndex,
      onSelectIndex,
      onConfirm,
      onCancel,
      enabled = true,
      wrap = true,
    } = current;
    if (!enabled || themes.length === 0) return;
    const count = themes.length;

    const admitStep = (): boolean => {
      const now = performance.now();
      if (event.repeat && now - lastStepAt < REPEAT_STEP_INTERVAL_MS) {
        return false;
      }
      lastStepAt = now;
      return true;
    };

    if (event.key === "ArrowLeft" || event.key === "h") {
      event.preventDefault();
      event.stopPropagation();
      if (!admitStep()) return;
      const nextIndex = wrap
        ? (activeIndex - 1 + count) % count
        : Math.max(0, activeIndex - 1);
      onSelectIndex(nextIndex);
      return;
    }

    if (event.key === "ArrowRight" || event.key === "l") {
      event.preventDefault();
      event.stopPropagation();
      if (!admitStep()) return;
      const nextIndex = wrap
        ? (activeIndex + 1) % count
        : Math.min(count - 1, activeIndex + 1);
      onSelectIndex(nextIndex);
      return;
    }

    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      event.stopPropagation();
      const origin =
        typeof window !== "undefined"
          ? {
              x: Math.round(window.innerWidth / 2),
              y: Math.round(window.innerHeight / 2),
            }
          : undefined;
      onConfirm?.(origin);
      return;
    }

    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onCancel?.();
      return;
    }

    if (
      event.key.length === 1 &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      /^[a-zA-Z]$/.test(event.key)
    ) {
      const char = event.key.toLowerCase();
      for (let offset = 1; offset <= count; offset += 1) {
        const candidateIndex = (activeIndex + offset) % count;
        const candidate = themes[candidateIndex];
        const labelMatch = candidate?.label.toLowerCase().startsWith(char);
        const idMatch = candidate?.id.toLowerCase().startsWith(char);
        if (labelMatch || idMatch) {
          event.preventDefault();
          event.stopPropagation();
          onSelectIndex(candidateIndex);
          return;
        }
      }
    }
  };

  if (typeof window !== "undefined") {
    window.addEventListener("keydown", onKeyDown, { capture: true });
  }

  return {
    update(next) {
      if (destroyed) return;
      const themesChanged =
        next.themes !== undefined && next.themes !== current.themes;
      current = {
        ...current,
        ...next,
        ...(themesChanged ? { themes: [...(next.themes ?? [])] } : {}),
      };
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (typeof window !== "undefined") {
        window.removeEventListener("keydown", onKeyDown, { capture: true });
      }
    },
  };
}
