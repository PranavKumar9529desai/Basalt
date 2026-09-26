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
  onConfirm?: (theme: ThemeMeta, origin?: { x: number; y: number }) => void;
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

  // Stable refs for event callbacks
  const onSelectRef = React.useRef(onSelectIndex);
  onSelectRef.current = onSelectIndex;
  const onConfirmRef = React.useRef(onConfirm);
  onConfirmRef.current = onConfirm;

  const handleCardClick = React.useCallback(
    (
      theme: ThemeMeta,
      index: number,
      isSelected: boolean,
      e?: React.MouseEvent<HTMLButtonElement>,
    ) => {
      if (isSelected) {
        const origin = e
          ? { x: Math.round(e.clientX), y: Math.round(e.clientY) }
          : undefined;
        onConfirmRef.current?.(theme, origin);
      } else {
        onSelectRef.current(index);
      }
    },
    [],
  );

  // Visible window: render up to 2 items on each side of the active index (5 cards max)
  const visibleCards = useMemo(() => {
    const count = themes.length;
    if (count <= 5) {
      return themes.map((theme, index) => {
        const offset = index - activeIndex;
        return { theme, index, offset, absOffset: Math.abs(offset) };
      });
    }

    const list = [];
    const half = 2;
    for (let offset = -half; offset <= half; offset++) {
      const index = (activeIndex + offset + count) % count;
      const theme = themes[index];
      if (theme) {
        list.push({ theme, index, offset, absOffset: Math.abs(offset) });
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

          // 3D positioning calculation with premium Omarchy depth
          // Center card: rotateY(0deg), translateZ(70px), scale(1)
          // Flanking cards: sleek 46deg tilt, tight cascading depth, crisp step offsets
          const rotateY = isSelected ? 0 : -sign * 46;
          const translateX = isSelected
            ? 0
            : sign * (270 + (absOffset - 1) * 115);
          const translateZ = isSelected ? 70 : -absOffset * 95;
          const scale = isSelected ? 1 : Math.max(0.78, 1 - absOffset * 0.06);
          const opacity = isSelected ? 1 : Math.max(0.35, 1 - absOffset * 0.18);
          const zIndex = 50 - absOffset * 10;

          return (
            <div
              key={theme.id}
              style={{
                transform: `translateX(${translateX}px) translateZ(${translateZ}px) rotateY(${rotateY}deg) scale(${scale})`,
                opacity,
                zIndex,
                transition:
                  "transform 200ms cubic-bezier(0.2, 0, 0, 1), opacity 160ms cubic-bezier(0.2, 0, 0, 1)",
                backfaceVisibility: "hidden",
                WebkitBackfaceVisibility: "hidden",
                willChange: "transform, opacity",
              }}
              className={`absolute ${isSelected ? "cursor-default" : "cursor-pointer hover:brightness-105"}`}
            >
              <ThemePreviewCard
                theme={theme}
                isSelected={isSelected}
                onClick={(e) => handleCardClick(theme, index, isSelected, e)}
              />
            </div>
          );
        })}
      </div>

      {/* ── Active Theme Spotlight: Bold theme name with snappy keyframe swap ── */}
      {activeTheme && (
        <div
          key={activeTheme.id}
          className="mt-8 flex flex-col items-center text-center animate-in fade-in zoom-in-95 duration-150"
        >
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--sat-text-primary)] select-none drop-shadow-md">
            {activeTheme.label}
          </h2>
        </div>
      )}
    </div>
  );
};
