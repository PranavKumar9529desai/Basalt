import { themes } from "@workspace/theme/manifest";
import {
  ThemeCarousel,
  useThemePickerNavigation,
} from "@workspace/ui/components/theme-preview";
import React, { useEffect, useMemo, useState } from "react";
import { useLiveThemePreviewStore } from "../lib/useLiveThemePreview";

/**
 * ThemePickerModal — Omarchy-inspired 3D Coverflow Theme Switcher Modal (T5).
 *
 * Provides a full-screen blurred stage with a 3D perspective carousel.
 * Clean, distraction-free aesthetic matching Omarchy:
 * - Only the 3D coverflow cards and the bold theme title underneath.
 * - Commits on Enter (with ViewTransition wave), cleanly reverts on Escape or backdrop click.
 */
export const ThemePickerModal: React.FC = () => {
  const {
    isOpen,
    initialThemeId,
    candidateThemeId,
    setCandidate,
    commit,
    revert,
  } = useLiveThemePreviewStore();

  // Safety cleanup: unexpected unmount rolls back uncommitted theme
  useEffect(() => {
    return () => {
      const state = useLiveThemePreviewStore.getState();
      if (state.isOpen && state.initialThemeId) {
        state.revert();
      }
    };
  }, []);

  // Sync active index with candidate or initial theme
  const initialIndex = useMemo(() => {
    const targetId = candidateThemeId || initialThemeId || "dark";
    const found = themes.findIndex((t) => t.id === targetId);
    return found >= 0 ? found : 0;
  }, [candidateThemeId, initialThemeId]);

  const [activeIndex, setActiveIndex] = useState(initialIndex);

  // When modal opens or initialTheme changes, reset activeIndex
  useEffect(() => {
    if (isOpen) {
      setActiveIndex(initialIndex);
    }
  }, [isOpen, initialIndex]);

  const handleSelectIndex = (index: number) => {
    setActiveIndex(index);
    const theme = themes[index];
    if (theme) {
      setCandidate(theme.id);
    }
  };

  // Keyboard navigation & quick-jump engine (T4)
  useThemePickerNavigation({
    themes,
    activeIndex,
    onSelectIndex: handleSelectIndex,
    onConfirm: commit,
    onCancel: revert,
    enabled: isOpen,
    wrap: true,
  });

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center select-none p-6 animate-in fade-in duration-200">
      {/* ── Blurred Backdrop (Exempt modal backdrop button) ── */}
      {/* oxlint-disable-next-line basalt/no-raw-button-in-apps */}
      <button
        type="button"
        tabIndex={-1}
        onClick={revert}
        aria-label="Close backdrop"
        className="fixed inset-0 bg-black/65 backdrop-blur-md cursor-default -z-10"
      />

      {/* ── Center Stage: 3D Coverflow + Theme Name ── */}
      <div className="w-full max-w-6xl flex items-center justify-center">
        <ThemeCarousel
          themes={themes}
          activeIndex={activeIndex}
          onSelectIndex={handleSelectIndex}
          onConfirm={commit}
        />
      </div>
    </div>
  );
};
