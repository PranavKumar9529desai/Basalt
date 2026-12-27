import { themes as manifestThemes } from "@workspace/theme/manifest";
import type { ThemeMeta } from "@workspace/theme/manifest";
import {
  createThemePickerNavigation,
  mountThemeDock,
  orderThemesByPolarity,
  type ThemeDockHandle,
  type ThemePickerNavigationHandle,
} from "@workspace/ui/components/theme-preview";
import {
  mountVanillaDialog,
  type VanillaDialog,
} from "@workspace/ui/components/ui/vanilla-primitive";

import { THEME_PICKER_MODAL_ID } from "../lib/theme-transition";
import "./theme-dock.css";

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

const CONTENT_CLASS =
  "fixed inset-0 flex items-end justify-center pb-7 px-4 bg-transparent border-0 shadow-none pointer-events-none outline-hidden select-none";

const OVERLAY_CLASS =
  "data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 data-closed:fill-mode-both bg-transparent duration-100 fixed inset-0 isolate";

function resolveActiveIndex(
  themes: readonly ThemeMeta[],
  initialThemeId: string | null | undefined,
): number {
  const targetId = initialThemeId || "dark";
  const found = themes.findIndex((theme) => theme.id === targetId);
  return found >= 0 ? found : 0;
}

/**
 * Unobstructed live-canvas floating theme dock modal (ADR-0151).
 * Orders themes by polarity (dark then light) so arrow navigation and the
 * swatch strip share one order, optically centered over the main workspace.
 */
export function mountThemePickerModal(
  initial: ThemePickerModalOptions,
): ThemePickerModalHandle {
  let orderedThemes: ThemeMeta[] = orderThemesByPolarity(
    initial.themes ?? manifestThemes,
  ).ordered;
  let current: ThemePickerModalOptions = {
    ...initial,
    themes: orderedThemes,
  };
  let destroyed = false;
  let activeIndex = resolveActiveIndex(orderedThemes, current.initialThemeId);
  let dock: ThemeDockHandle | null = null;
  let positioner: HTMLDivElement | null = null;
  let navigation: ThemePickerNavigationHandle | null = null;
  let titleEl: HTMLHeadingElement | null = null;
  let resizeCleanup: (() => void) | null = null;

  const emitSelect = (index: number): void => {
    if (index < 0 || index >= orderedThemes.length) return;
    activeIndex = index;
    dock?.update({ activeIndex });
    navigation?.update({ activeIndex });
    const target = orderedThemes[index];
    if (target) current.onSelectTheme?.(target.id);
  };

  const confirmTheme = (
    theme?: ThemeMeta,
    origin?: { x: number; y: number },
  ): void => {
    const target = theme ?? orderedThemes[activeIndex];
    if (!target) return;
    current.onSelectTheme?.(target.id);
    current.onCommit?.(origin);
  };

  const alignPositioner = (): void => {
    if (!positioner || !dock || typeof window === "undefined") return;
    const rootEl = document.querySelector<HTMLElement>(
      ".workspace-split.mod-root",
    );
    if (!rootEl) {
      positioner.style.transform = "";
      return;
    }
    const rect = rootEl.getBoundingClientRect();
    if (rect.width <= 0) {
      positioner.style.transform = "";
      return;
    }
    const rawOffset = Math.round(
      rect.left + rect.width / 2 - window.innerWidth / 2,
    );
    const dockWidth = dock.element.getBoundingClientRect().width;
    const maxOffset = Math.max(
      0,
      Math.floor((window.innerWidth - dockWidth) / 2) - 16,
    );
    const offset = Math.max(-maxOffset, Math.min(maxOffset, rawOffset));
    positioner.style.transform = offset !== 0 ? `translateX(${offset}px)` : "";
  };

  const teardownDock = (): void => {
    resizeCleanup?.();
    resizeCleanup = null;
    dock?.destroy();
    dock = null;
    positioner?.remove();
    positioner = null;
  };

  const teardownContent = (): void => {
    teardownDock();
    titleEl = null;
  };

  const mountContent = (content: HTMLDivElement): void => {
    teardownContent();
    content.replaceChildren();
    content.style.viewTransitionName = "none";

    titleEl = document.createElement("h2");
    titleEl.className = "sr-only";
    titleEl.setAttribute("data-slot", "dialog-title");
    titleEl.textContent = "Choose theme";

    positioner = document.createElement("div");
    positioner.className = "pointer-events-none";
    content.append(titleEl, positioner);

    dock = mountThemeDock(positioner, {
      themes: orderedThemes,
      activeIndex,
      onSelectIndex: emitSelect,
      onConfirm: confirmTheme,
    });

    alignPositioner();
    if (typeof window !== "undefined") {
      window.addEventListener("resize", alignPositioner);
      resizeCleanup = () =>
        window.removeEventListener("resize", alignPositioner);
    }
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
    themes: orderedThemes,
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
      activeIndex = resolveActiveIndex(orderedThemes, current.initialThemeId);
      dialog.setOpen(true);
      dock?.update({ activeIndex });
      alignPositioner();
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
      if (themesChanged) {
        orderedThemes = orderThemesByPolarity(
          next.themes ?? manifestThemes,
        ).ordered;
      }
      current = {
        ...current,
        ...next,
        themes: orderedThemes,
      };
      if (themesChanged) {
        activeIndex = Math.min(
          activeIndex,
          Math.max(0, orderedThemes.length - 1),
        );
      }
      if (
        current.isOpen &&
        next.initialThemeId !== undefined &&
        next.initialThemeId !== previousInitial
      ) {
        const found = resolveActiveIndex(orderedThemes, next.initialThemeId);
        if (found >= 0) activeIndex = found;
      }
      if (next.isOpen !== undefined) syncOpen(next.isOpen);
      dock?.update({
        themes: orderedThemes,
        activeIndex,
        onSelectIndex: emitSelect,
        onConfirm: confirmTheme,
      });
      if (themesChanged) alignPositioner();
      navigation?.update({
        themes: orderedThemes,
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
