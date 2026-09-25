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
 * Positions large theme cards in 3D space (`perspective: 1200px`, `rotateY`, `translateZ`)
 * with silky cubic-bezier transforms, depth-of-field blur, and a minimalist spotlight theme name.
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
    const list = [];
    const min = Math.max(0, activeIndex - 4);
    const max = Math.min(themes.length - 1, activeIndex + 4);
    for (let i = min; i <= max; i++) {
      const offset = i - activeIndex;
      const theme = themes[i];
      if (theme) {
        list.push({ theme, index: i, offset, absOffset: Math.abs(offset) });
      }
    }
    return list;
  }, [themes, activeIndex]);

  return (
    <div
      className={`relative w-full flex flex-col items-center justify-center select-none overflow-visible py-4 ${className}`}
    >
      {/* ── 3D Perspective Stage ── */}
      <div
        className="relative w-full h-[400px] sm:h-[470px] md:h-[510px] flex items-center justify-center"
        style={{
          perspective: "1200px",
          transformStyle: "preserve-3d",
        }}
      >
        {visibleCards.map(({ theme, index, offset, absOffset }) => {
          const isSelected = offset === 0;
          const sign = Math.sign(offset);

          // 3D positioning calculation matching Omarchy
          // Center card: rotateY(0deg), translateZ(60px), scale(1)
          // Flanking cards: sharply tilted (±52deg), cascading in depth with tight overlapping offsets
          const rotateY = isSelected ? 0 : -sign * 52;
          const translateX = isSelected
            ? 0
            : sign * (255 + (absOffset - 1) * 110);
          const translateZ = isSelected ? 60 : -absOffset * 105;
          const scale = isSelected ? 1 : Math.max(0.74, 1 - absOffset * 0.065);
          const opacity = isSelected ? 1 : Math.max(0.28, 1 - absOffset * 0.16);
          const blur = isSelected ? 0 : Math.min(2.5, (absOffset - 1) * 0.8);
          const zIndex = 50 - absOffset * 10;

          return (
            <div
              key={theme.id}
              style={{
                transform: `translateX(${translateX}px) translateZ(${translateZ}px) rotateY(${rotateY}deg) scale(${scale})`,
                opacity,
                filter: blur > 0 ? `blur(${blur}px)` : "none",
                zIndex,
                transition:
                  "transform 380ms cubic-bezier(0.22, 1, 0.36, 1), opacity 380ms ease, filter 380ms ease",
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

      {/* ── Active Theme Spotlight: Only the theme name (matching Omarchy) ── */}
      {activeTheme && (
        <div className="mt-8 flex flex-col items-center text-center animate-in fade-in duration-200">
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--sat-text-primary)] select-none drop-shadow-md">
            {activeTheme.label}
          </h2>
        </div>
      )}
    </div>
  );
};
