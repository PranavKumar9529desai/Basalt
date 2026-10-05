import { themes } from "@workspace/theme/manifest";
import {
  ThemeCarousel,
  useThemePickerNavigation,
} from "@workspace/ui/components/theme-preview";
import React, { useCallback, useEffect, useState } from "react";
import {
  THEME_PICKER_MODAL_ID,
  useLiveThemePreviewStore,
} from "../lib/useLiveThemePreview";

/**
 * ThemePickerModal — Omarchy-inspired 3D Coverflow Theme Switcher Modal (T5).
 *
 * Provides a full-screen blurred stage with a 3D perspective carousel.
 * Clean, distraction-free aesthetic matching Omarchy:
 * - Only the 3D coverflow cards and the bold theme title underneath.
 * - Commits on Enter (with ViewTransition wave), cleanly reverts on Escape or backdrop click.
 */
export const ThemePickerModal: React.FC = () => {
  const isOpen = useLiveThemePreviewStore((s) => s.isOpen);
  const initialThemeId = useLiveThemePreviewStore((s) => s.initialThemeId);
  const commit = useLiveThemePreviewStore((s) => s.commit);
  const revert = useLiveThemePreviewStore((s) => s.revert);
  const setCandidate = useLiveThemePreviewStore((s) => s.setCandidate);

  // Safety cleanup: unexpected unmount rolls back uncommitted theme
  useEffect(() => {
    return () => {
      const state = useLiveThemePreviewStore.getState();
      if (state.isOpen && state.initialThemeId) {
        state.revert();
      }
    };
  }, []);

  const [activeIndex, setActiveIndex] = useState(() => {
    const targetId = initialThemeId || "dark";
    const found = themes.findIndex((t) => t.id === targetId);
    return found >= 0 ? found : 0;
  });

  // When modal opens or initialThemeId changes, sync activeIndex
  useEffect(() => {
    if (isOpen && initialThemeId) {
      const found = themes.findIndex((t) => t.id === initialThemeId);
      if (found >= 0) {
        setActiveIndex(found);
      }
    }
  }, [isOpen, initialThemeId]);

  const handleSelectIndex = useCallback(
    (index: number) => {
      setActiveIndex(index);
      const targetTheme = themes[index];
      if (targetTheme) {
        setCandidate(targetTheme.id as any);
      }
    },
    [setCandidate],
  );

  const handleConfirm = useCallback(
    (
      themeOrOrigin?: { id?: string; x?: number; y?: number },
      maybeOrigin?: { x: number; y: number },
    ) => {
      let theme: { id: string } | undefined;
      let origin: { x: number; y: number } | undefined;

      if (
        themeOrOrigin &&
        "id" in themeOrOrigin &&
        typeof themeOrOrigin.id === "string"
      ) {
        theme = { id: themeOrOrigin.id };
        origin = maybeOrigin;
      } else if (
        themeOrOrigin &&
        "x" in themeOrOrigin &&
        "y" in themeOrOrigin
      ) {
        origin = themeOrOrigin as { x: number; y: number };
      }

      const targetTheme = theme ?? themes[activeIndex];
      if (targetTheme) {
        setCandidate(targetTheme.id as any);
        commit(origin);
      }
    },
    [activeIndex, commit, setCandidate],
  );

  // Keyboard navigation & quick-jump engine (T4)
  useThemePickerNavigation({
    themes,
    activeIndex,
    onSelectIndex: handleSelectIndex,
    onConfirm: handleConfirm,
    onCancel: revert,
    enabled: isOpen,
    wrap: true,
  });

  if (!isOpen) return null;

  return (
    <div
      id={THEME_PICKER_MODAL_ID}
      style={{ viewTransitionName: "none" }}
      className="fixed inset-0 z-[100] flex items-center justify-center select-none p-6 animate-in fade-in duration-200"
    >
      {/* ── Modal Backdrop (Exempt modal backdrop button) ── */}
      {/* oxlint-disable-next-line basalt/no-raw-button-in-apps */}
      <button
        type="button"
        tabIndex={-1}
        onClick={revert}
        aria-label="Close backdrop"
        className="fixed inset-0 bg-black/70 backdrop-blur-md cursor-default -z-10"
      />

      {/* ── Center Stage: 3D Coverflow + Theme Name ── */}
      <div className="w-full max-w-6xl flex items-center justify-center">
        <ThemeCarousel
          themes={themes}
          activeIndex={activeIndex}
          onSelectIndex={handleSelectIndex}
          onConfirm={handleConfirm}
        />
      </div>
    </div>
  );
};
