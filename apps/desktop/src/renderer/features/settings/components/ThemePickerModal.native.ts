import { themes as manifestThemes } from "@workspace/theme/manifest";
import type { ThemeMeta } from "@workspace/theme/manifest";
import {
  createThemePickerNavigation,
  mountThemeCarousel,
  type ThemeCarouselHandle,
  type ThemePickerNavigationHandle,
} from "@workspace/ui/components/theme-preview";
import {
  mountVanillaDialog,
  type VanillaDialog,
} from "@workspace/ui/components/ui/vanilla-primitive";
import {
  DIALOG_CONTENT_CLASS,
  DIALOG_OVERLAY_CLASS,
} from "@workspace/ui/lib/dialogClasses";
import { cn } from "@workspace/ui/lib/utils";

import { THEME_PICKER_MODAL_ID } from "../lib/theme-transition";

export interface ThemePickerModalOptions {
  isOpen: boolean;
  initialThemeId?: string | null;
  themes?: readonly ThemeMeta[];
  onSelectTheme?: (id: string) => void;
  onCommit?: (origin?: { x: number; y: number }) => void;
  onRevert?: () => void;
}

export interface ThemePickerModalHandle {
  update(next: Partial<ThemePickerModalOptions>): void;
  destroy(): void;
}

const CONTENT_CLASS = cn(
  DIALOG_CONTENT_CLASS,
  "flex h-full max-h-full w-full max-w-none items-center justify-center gap-0 overflow-hidden rounded-none border-0 bg-transparent p-6 shadow-none select-none duration-200 sm:max-w-none",
);

const OVERLAY_CLASS = cn(DIALOG_OVERLAY_CLASS, "backdrop-blur-md");

function resolveActiveIndex(
  themes: readonly ThemeMeta[],
  initialThemeId: string | null | undefined,
): number {
  const targetId = initialThemeId || "dark";
  const found = themes.findIndex((theme) => theme.id === targetId);
  return found >= 0 ? found : 0;
}

/**
 * Native Omarchy-inspired 3D coverflow theme picker modal (T5, ADR-0151).
 * Keyboard navigation, carousel, and dialog lifecycle live outside React.
 */
export function mountThemePickerModal(
  initial: ThemePickerModalOptions,
): ThemePickerModalHandle {
  let current: ThemePickerModalOptions = {
    ...initial,
    themes: initial.themes ? [...initial.themes] : manifestThemes,
  };
  let destroyed = false;
  let activeIndex = resolveActiveIndex(
    current.themes ?? manifestThemes,
    current.initialThemeId,
  );
  let carousel: ThemeCarouselHandle | null = null;
  let navigation: ThemePickerNavigationHandle | null = null;
  let titleEl: HTMLHeadingElement | null = null;

  const themeList = (): readonly ThemeMeta[] =>
    current.themes ?? manifestThemes;

  const emitSelect = (index: number): void => {
    const list = themeList();
    if (index < 0 || index >= list.length) return;
    activeIndex = index;
    carousel?.update({ activeIndex });
    navigation?.update({ activeIndex });
    const target = list[index];
    if (target) current.onSelectTheme?.(target.id);
  };

  const confirmTheme = (
    theme?: ThemeMeta,
    origin?: { x: number; y: number },
  ): void => {
    const list = themeList();
    const target = theme ?? list[activeIndex];
    if (!target) return;
    current.onSelectTheme?.(target.id);
    current.onCommit?.(origin);
  };

  const teardownCarousel = (): void => {
    carousel?.destroy();
    carousel = null;
  };

  const teardownContent = (): void => {
    teardownCarousel();
    titleEl = null;
  };

  const mountContent = (content: HTMLDivElement): void => {
    teardownContent();
    content.replaceChildren();
    content.style.viewTransitionName = "none";
    content.style.alignItems = "center";
    content.style.justifyContent = "center";

    titleEl = document.createElement("h2");
    titleEl.className = "sr-only";
    titleEl.setAttribute("data-slot", "dialog-title");
    titleEl.textContent = "Choose theme";

    const center = document.createElement("div");
    center.className =
      "w-full max-w-6xl flex items-center justify-center";
    content.append(titleEl, center);

    carousel = mountThemeCarousel(center, {
      themes: [...themeList()],
      activeIndex,
      onSelectIndex: emitSelect,
      onConfirm: confirmTheme,
    });
  };

  let dialog!: VanillaDialog;
  dialog = mountVanillaDialog({
    open: false,
    modal: true,
    className: CONTENT_CLASS,
    overlayClassName: OVERLAY_CLASS,
    contentAttributes: {
      id: THEME_PICKER_MODAL_ID,
      "data-slot": "dialog-content",
      "aria-label": "Choose theme",
    },
    overlayAttributes: { "data-slot": "dialog-backdrop" },
    onOpenChange: (open, details) => {
      if (destroyed) return;
      if (open) return;
      const reason = (details as { reason?: string } | undefined)?.reason;
      if (reason === "escape-key") return;
      current.onRevert?.();
    },
    onContentChange: (content) => {
      if (content) mountContent(content);
      else teardownContent();
    },
  });

  navigation = createThemePickerNavigation({
    themes: themeList(),
    activeIndex,
    enabled: current.isOpen,
    wrap: true,
    onSelectIndex: emitSelect,
    onConfirm: (origin) => confirmTheme(undefined, origin),
    onCancel: () => current.onRevert?.(),
  });

  let open = false;
  const syncOpen = (nextOpen: boolean): void => {
    if (destroyed || nextOpen === open) return;
    open = nextOpen;
    if (nextOpen) {
      activeIndex = resolveActiveIndex(themeList(), current.initialThemeId);
      dialog.setOpen(true);
      carousel?.update({ activeIndex });
    } else {
      dialog.setOpen(false);
    }
    navigation?.update({ activeIndex, enabled: nextOpen });
  };

  syncOpen(current.isOpen);

  return {
    update(next) {
      if (destroyed) return;
      const previousInitial = current.initialThemeId;
      const themesChanged =
        next.themes !== undefined && next.themes !== current.themes;
      current = {
        ...current,
        ...next,
        ...(themesChanged ? { themes: [...(next.themes ?? [])] } : {}),
      };
      if (themesChanged) {
        activeIndex = Math.min(activeIndex, Math.max(0, themeList().length - 1));
      }
      if (
        current.isOpen &&
        next.initialThemeId !== undefined &&
        next.initialThemeId !== previousInitial
      ) {
        const found = resolveActiveIndex(themeList(), next.initialThemeId);
        if (found >= 0) activeIndex = found;
      }
      if (next.isOpen !== undefined) syncOpen(next.isOpen);
      carousel?.update({
        themes: [...themeList()],
        activeIndex,
        onSelectIndex: emitSelect,
        onConfirm: confirmTheme,
      });
      navigation?.update({
        themes: themeList(),
        activeIndex,
        enabled: current.isOpen,
        onSelectIndex: emitSelect,
        onConfirm: (origin) => confirmTheme(undefined, origin),
        onCancel: () => current.onRevert?.(),
      });
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      navigation?.destroy();
      navigation = null;
      dialog.destroy();
      teardownContent();
    },
  };
}
