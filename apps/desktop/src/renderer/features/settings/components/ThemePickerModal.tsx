import { themes } from "@workspace/theme/manifest";
import {
  ThemeCarousel,
  useThemePickerNavigation,
} from "@workspace/ui/components/theme-preview";
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@workspace/ui/components/ui/dialog";
import React, { useCallback, useEffect, useState } from "react";
import { THEME_PICKER_MODAL_ID } from "../lib/theme-transition";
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
  const isOpen = useLiveThemePreviewStore((s) => s.isOpen);
  const initialThemeId = useLiveThemePreviewStore((s) => s.initialThemeId);
  const commit = useLiveThemePreviewStore((s) => s.commit);
  const revert = useLiveThemePreviewStore((s) => s.revert);
  const setCandidate = useLiveThemePreviewStore((s) => s.setCandidate);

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

  // Keyboard navigation & quick-jump engine (T4). Its capture-phase Escape
  // handler reverts (and stops the event before it reaches the Dialog), so
  // Escape closes through onCancel; the Dialog below owns backdrop/outside
  // closing, and an escape-key close reaching it is already handled.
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
    <Dialog
      open={isOpen}
      onOpenChange={(open, details) => {
        if (!open && details.reason !== "escape-key") revert();
      }}
    >
      <DialogContent
        id={THEME_PICKER_MODAL_ID}
        style={{ viewTransitionName: "none" }}
        showCloseButton={false}
        overlayClassName="backdrop-blur-md"
        className="flex h-full max-h-full w-full max-w-none items-center justify-center gap-0 overflow-hidden rounded-none border-0 bg-transparent p-6 shadow-none select-none duration-200 sm:max-w-none"
      >
        <DialogTitle className="sr-only">Choose theme</DialogTitle>
        {/* ── Center Stage: 3D Coverflow + Theme Name ── */}
        <div className="w-full max-w-6xl flex items-center justify-center">
          <ThemeCarousel
            themes={themes}
            activeIndex={activeIndex}
            onSelectIndex={handleSelectIndex}
            onConfirm={handleConfirm}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
};
