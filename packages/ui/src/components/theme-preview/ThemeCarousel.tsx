import type { ThemeMeta } from "@workspace/theme/manifest";
import React, { useMemo } from "react";
import { ThemePreviewCard } from "./ThemePreviewCard";

export interface ThemeCarouselProps {
  /** All available themes to browse. */
  themes: ThemeMeta[];
  /** The currently spotlighted / active theme index. */
  activeIndex: number;
  /** Callback when a card is selected / clicked. */
  onSelectIndex: (index: number) => void;
  /** Optional callback when the spotlight card is confirmed / activated. */
  onConfirm?: (theme: ThemeMeta) => void;
  /** Optional extra classes on the carousel stage container. */
  className?: string;
}

/**
 * ThemeCarousel — Omarchy-inspired 3D perspective coverflow stage (T2).
 *
 * Positions theme cards in 3D space (`perspective: 1100px`, `rotateY`, `translateZ`)
 * with silky cubic-bezier transforms, depth-of-field blur, and dynamic spotlight typography.
 */
export const ThemeCarousel: React.FC<ThemeCarouselProps> = ({
  themes,
  activeIndex,
  onSelectIndex,
  onConfirm,
  className = "",
}) => {
  const activeTheme = themes[activeIndex] ?? themes[0];

  // Visible window: render up to 4 items on each side of the active index
  const visibleCards = useMemo(() => {
    return themes.map((theme, index) => {
      const offset = index - activeIndex;
      const absOffset = Math.abs(offset);
      const isVisible = absOffset <= 4;
      return { theme, index, offset, absOffset, isVisible };
    });
  }, [themes, activeIndex]);

  return (
    <div
      className={`relative w-full flex flex-col items-center justify-center select-none overflow-hidden py-12 ${className}`}
    >
      {/* ── 3D Perspective Stage ── */}
      <div
        className="relative w-full h-[290px] sm:h-[320px] flex items-center justify-center"
        style={{
          perspective: "1100px",
          transformStyle: "preserve-3d",
        }}
      >
        {visibleCards.map(({ theme, index, offset, absOffset, isVisible }) => {
          if (!isVisible) return null;

          const isSelected = offset === 0;
          const sign = Math.sign(offset);

          // 3D positioning calculation
          // Center card: rotateY(0deg), translateZ(0px)
          // Flanking cards: rotateY(-sign * 38deg), translateZ(-absOffset * 90px), offset translateX
          const rotateY = isSelected ? 0 : -sign * 38;
          const translateX = isSelected
            ? 0
            : sign * (220 + (absOffset - 1) * 90);
          const translateZ = isSelected ? 40 : -absOffset * 85;
          const scale = isSelected ? 1 : Math.max(0.74, 1 - absOffset * 0.08);
          const opacity = isSelected ? 1 : Math.max(0.25, 1 - absOffset * 0.22);
          const blur = isSelected ? 0 : Math.min(2.5, absOffset * 0.8);
          const zIndex = 50 - absOffset;

          return (
            <div
              key={theme.id}
              style={{
                transform: `translateX(${translateX}px) translateZ(${translateZ}px) rotateY(${rotateY}deg) scale(${scale})`,
                opacity,
                filter: blur > 0 ? `blur(${blur}px)` : "none",
                zIndex,
                transition:
                  "transform 360ms cubic-bezier(0.22, 1, 0.36, 1), opacity 360ms ease, filter 360ms ease",
                transformStyle: "preserve-3d",
                willChange: "transform, opacity, filter",
              }}
              className="absolute"
            >
              <ThemePreviewCard
                theme={theme}
                isSelected={isSelected}
                onClick={() => {
                  if (isSelected) {
                    onConfirm?.(theme);
                  } else {
                    onSelectIndex(index);
                  }
                }}
              />
            </div>
          );
        })}
      </div>

      {/* ── Active Theme Spotlight Name & Metadata ── */}
      {activeTheme && (
        <div className="mt-6 flex flex-col items-center text-center animate-in fade-in zoom-in-95 duration-200">
          <div className="flex items-center gap-2">
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--sat-text-primary)]">
              {activeTheme.label}
            </h2>
            <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-full bg-[var(--sat-surface-2)] text-[var(--sat-text-muted)] border border-[var(--sat-layout-border)]">
              {activeTheme.mode}
            </span>
          </div>
          {activeTheme.description && (
            <p className="mt-1 text-xs text-[var(--sat-text-muted)] max-w-sm">
              {activeTheme.description}
            </p>
          )}

          {/* Stepper dots indicator */}
          <div className="flex items-center gap-1.5 mt-3">
            {themes.map((t, idx) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onSelectIndex(idx)}
                aria-label={`Select ${t.label}`}
                className={`transition-all duration-200 rounded-full ${
                  idx === activeIndex
                    ? "w-5 h-1.5 bg-[var(--sat-accent-primary)]"
                    : "w-1.5 h-1.5 bg-[var(--sat-layout-border)] hover:bg-[var(--sat-text-muted)]"
                }`}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
