import { useLayoutEffect, useRef } from "react";
import type { ThemeMeta } from "@workspace/theme/manifest";

import {
  createThemePickerNavigation,
  type ThemePickerNavigationHandle,
} from "./useThemePickerNavigation.native";

export interface UseThemePickerNavigationOptions {
  themes: ThemeMeta[];
  activeIndex: number;
  onSelectIndex: (index: number) => void;
  onConfirm?: (origin?: { x: number; y: number }) => void;
  onCancel?: () => void;
  enabled?: boolean;
  wrap?: boolean;
}

/**
 * Thin compatibility hook over `createThemePickerNavigation` (wrapper cleanup
 * deferred to #647).
 */
export function useThemePickerNavigation(options: UseThemePickerNavigationOptions): void {
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const handleRef = useRef<ThemePickerNavigationHandle | null>(null);

  useLayoutEffect(() => {
    const handle = createThemePickerNavigation({
      themes: optionsRef.current.themes,
      activeIndex: optionsRef.current.activeIndex,
      enabled: optionsRef.current.enabled,
      wrap: optionsRef.current.wrap,
      onSelectIndex: (index) => optionsRef.current.onSelectIndex(index),
      onConfirm: (origin) => optionsRef.current.onConfirm?.(origin),
      onCancel: () => optionsRef.current.onCancel?.(),
    });
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    handleRef.current?.update({
      themes: options.themes,
      activeIndex: options.activeIndex,
      enabled: options.enabled,
      wrap: options.wrap,
      onSelectIndex: (index) => optionsRef.current.onSelectIndex(index),
      onConfirm: (origin) => optionsRef.current.onConfirm?.(origin),
      onCancel: () => optionsRef.current.onCancel?.(),
    });
  });
}
