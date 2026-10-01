import { IconChevronLeft, IconChevronRight } from "@tabler/icons-react";
import type { ThemeMeta } from "@workspace/theme/manifest";
import React, { useMemo } from "react";
import { Button } from "../ui/button";
import { ThemePreviewCard, prewarmThemePreviews } from "./ThemePreviewCard";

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

// Cards rendered either side of the centre: `VISIBLE_HALF` is the fan the user
// sees, and the staged slot is mounted one step early but hidden, because the
// window is keyed by `theme.id` — a card that mounts at the visible edge pops
// into place and pays its mount cost inside the band.
const VISIBLE_HALF = 2;
const MOUNT_HALF = VISIBLE_HALF + 1;
const EASE = "cubic-bezier(0.4, 0, 0.2, 1)";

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

  React.useEffect(() => {
    prewarmThemePreviews(themes);
  }, [themes]);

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

  // Window: VISIBLE_HALF cards each side of the active index, plus one staged
  // (hidden, pre-mounted) slot each side. Nothing is unmounted while it is
  // visible, so a step only ever mounts/unmounts a hidden card.
  const visibleCards = useMemo(() => {
    const count = themes.length;
    if (count <= VISIBLE_HALF * 2) {
      return themes.map((theme, index) => {
        const offset = index - activeIndex;
        return { theme, index, offset, absOffset: Math.abs(offset) };
      });
    }

    // 2*half+1 slots must stay distinct — wrap-around would render the same
    // theme twice (duplicate React keys) on short lists.
    const half = count >= MOUNT_HALF * 2 + 1 ? MOUNT_HALF : VISIBLE_HALF;
    const list = [];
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
      {/* ── 2.5D High-Speed GPU Stage ── */}
      <div className="relative w-full h-[400px] sm:h-[470px] md:h-[510px] flex items-center justify-center overflow-visible">
        {/* ── Direct Click Navigation Arrows ── */}
        <Button
          variant="outline"
          size="icon"
          aria-label="Previous theme"
          onClick={(e) => {
            e.stopPropagation();
            onSelectIndex((activeIndex - 1 + themes.length) % themes.length);
          }}
          className="absolute left-2 sm:left-6 z-[60] w-11 h-11 rounded-full bg-[var(--sat-surface-2)] border-[var(--sat-layout-border)] text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)] shadow-sm"
        >
          <IconChevronLeft size={22} stroke={2} />
        </Button>

        <Button
          variant="outline"
          size="icon"
          aria-label="Next theme"
          onClick={(e) => {
            e.stopPropagation();
            onSelectIndex((activeIndex + 1) % themes.length);
          }}
          className="absolute right-2 sm:right-6 z-[60] w-11 h-11 rounded-full bg-[var(--sat-surface-2)] border-[var(--sat-layout-border)] text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)] shadow-sm"
        >
          <IconChevronRight size={22} stroke={2} />
        </Button>

        {visibleCards.map(({ theme, index, offset, absOffset }) => {
          const isSelected = offset === 0;
          const sign = Math.sign(offset);
          const staged = absOffset > VISIBLE_HALF;

          // Pure 2.5D GPU composited transforms: zero 3D matrix rasterization
          const translateX = isSelected
            ? 0
            : sign * (320 + (absOffset - 1) * 140);
          const scale = isSelected ? 1 : Math.max(0.72, 1 - absOffset * 0.12);
          const opacity = isSelected ? 1 : Math.max(0.25, 1 - absOffset * 0.28);
          const zIndex = 50 - absOffset * 10;

          return (
            <div
              key={theme.id}
              style={{
                transform: `translate3d(${translateX}px, 0, 0) scale(${scale})`,
                opacity: staged ? 0 : opacity,
                zIndex,
                transition: `transform 100ms ${EASE}, opacity 100ms ${EASE}, visibility 0s${staged ? " 100ms" : ""}`,
                willChange: absOffset <= 1 ? "transform" : undefined,
                visibility: staged ? "hidden" : undefined,
                contain: "layout paint style",
              }}
              className={`absolute ${isSelected ? "cursor-default" : "cursor-pointer"}`}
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

      {/* ── Active Theme Spotlight: Bold theme name with zero layer invalidation ── */}
      <div className="mt-8 flex flex-col items-center text-center">
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--sat-text-primary)] select-none">
          {activeTheme?.label ?? ""}
        </h2>
      </div>
    </div>
  );
};
