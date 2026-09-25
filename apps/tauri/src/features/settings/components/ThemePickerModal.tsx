import { themes } from "@workspace/theme/manifest";
import { Button } from "@workspace/ui/components/ui/button";
import {
  ThemeCarousel,
  useThemePickerNavigation,
} from "@workspace/ui/components/theme-preview";
import React, { useEffect, useMemo, useState } from "react";
import { useThemePickerController } from "../lib/useLiveThemePreview";

/**
 * ThemePickerModal — Omarchy-inspired 3D Coverflow Theme Switcher Modal (T5).
 *
 * Provides a full-screen blurred stage with a 3D perspective carousel.
 * Live-morphs the background app in real time while browsing candidate themes.
 * Commits on Enter, cleanly reverts on Escape or backdrop click.
 */
export const ThemePickerModal: React.FC = () => {
  const {
    isOpen,
    initialThemeId,
    candidateThemeId,
    setCandidate,
    commit,
    revert,
    registerCleanup,
  } = useThemePickerController();

  // Register safety cleanup so unexpected unmount rolls back to initialThemeId
  useEffect(() => {
    return registerCleanup();
  }, [registerCleanup]);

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
    <div className="fixed inset-0 z-[100] flex flex-col justify-between items-center select-none p-6 animate-in fade-in duration-200">
      {/* ── Blurred Backdrop (Exempt modal backdrop button) ── */}
      {/* oxlint-disable-next-line basalt/no-raw-button-in-apps */}
      <button
        type="button"
        tabIndex={-1}
        onClick={revert}
        aria-label="Close backdrop"
        className="fixed inset-0 bg-black/65 backdrop-blur-md cursor-default -z-10"
      />

      {/* ── Top Header / Dismiss ── */}
      <div className="w-full max-w-5xl flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-widest text-[var(--sat-accent-primary)]">
            Appearance
          </span>
          <span className="text-xs text-[var(--sat-text-muted)]">/</span>
          <span className="text-xs text-[var(--sat-text-primary)]">
            Theme Gallery
          </span>
        </div>

        <Button
          variant="secondary"
          size="sm"
          onClick={revert}
          aria-label="Close theme picker"
          className="text-xs text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)] px-2.5 py-1"
        >
          Esc
        </Button>
      </div>

      {/* ── Center Stage: 3D Coverflow ── */}
      <div className="w-full max-w-5xl flex items-center justify-center my-auto">
        <ThemeCarousel
          themes={themes}
          activeIndex={activeIndex}
          onSelectIndex={handleSelectIndex}
          onConfirm={commit}
        />
      </div>

      {/* ── Bottom Footer / Navigation Keyboard Hints ── */}
      <div className="flex flex-wrap items-center justify-center gap-3 sm:gap-6 py-2 px-4 rounded-full bg-[var(--sat-surface-2)]/80 border border-[var(--sat-layout-border)] text-[11px] text-[var(--sat-text-muted)] shadow-xl">
        <div className="flex items-center gap-1.5">
          <kbd className="px-1.5 py-0.5 rounded bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)] font-mono text-[10px] border border-[var(--sat-layout-border)]">
            ←
          </kbd>
          <kbd className="px-1.5 py-0.5 rounded bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)] font-mono text-[10px] border border-[var(--sat-layout-border)]">
            →
          </kbd>
          <span>Navigate</span>
        </div>

        <div className="flex items-center gap-1.5">
          <kbd className="px-1.5 py-0.5 rounded bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)] font-mono text-[10px] border border-[var(--sat-layout-border)]">
            A-Z
          </kbd>
          <span>Quick Jump</span>
        </div>

        <div className="flex items-center gap-1.5">
          <kbd className="px-1.5 py-0.5 rounded bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)] font-mono text-[10px] border border-[var(--sat-layout-border)]">
            ↵ Enter
          </kbd>
          <span>Apply Theme</span>
        </div>

        <div className="flex items-center gap-1.5">
          <kbd className="px-1.5 py-0.5 rounded bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)] font-mono text-[10px] border border-[var(--sat-layout-border)]">
            Esc
          </kbd>
          <span>Cancel</span>
        </div>
      </div>
    </div>
  );
};
