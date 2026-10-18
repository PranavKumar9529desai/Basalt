import type { ThemeMeta } from "@workspace/theme/manifest";
import React, { useMemo } from "react";
import { Badge } from "../ui/badge";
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

// Cards rendered either side of the centre: `VISIBLE_HALF` is the fan the user
// sees, and the staged slot is mounted one step early but hidden, because the
// window is keyed by `theme.id` — a card that mounts at the visible edge pops
// into place and pays its mount cost inside the band.
const VISIBLE_HALF = 2;
const MOUNT_HALF = VISIBLE_HALF + 1;
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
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
  const wheelAccumulatorRef = React.useRef(0);
  const handleWheel = React.useCallback(
    (e: React.WheelEvent) => {
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && Math.abs(e.deltaX) > 8) {
        wheelAccumulatorRef.current += e.deltaX;
        const threshold = 40;
        if (wheelAccumulatorRef.current > threshold) {
          wheelAccumulatorRef.current = 0;
          const next = (activeIndex + 1) % themes.length;
          onSelectRef.current(next);
        } else if (wheelAccumulatorRef.current < -threshold) {
          wheelAccumulatorRef.current = 0;
          const prev = (activeIndex - 1 + themes.length) % themes.length;
          onSelectRef.current(prev);
        }
      }
    },
    [activeIndex, themes.length],
  );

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
      {/* 3D Perspective Stage */}
      <section
        aria-label="Theme carousel"
        onWheel={handleWheel}
        className="relative w-full h-[400px] sm:h-[470px] md:h-[510px] flex items-center justify-center outline-none"
        style={{
          perspective: "1200px",
          transformStyle: "preserve-3d",
        }}
      >
        {/* Dynamic Ambient Aura (GPU bloom behind active card) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center -z-10 overflow-visible"
        >
          <div
            className="w-[640px] sm:w-[720px] h-[400px] rounded-full blur-3xl opacity-30 transition-all duration-300 ease-out"
            style={{
              background:
                "radial-gradient(ellipse at center, var(--sat-accent-primary) 0%, color-mix(in srgb, var(--sat-accent-primary) 35%, transparent) 45%, transparent 70%)",
              transform: "translateZ(-30px)",
            }}
          />
        </div>
        {visibleCards.map(({ theme, index, offset, absOffset }) => {
          const isSelected = offset === 0;
          const sign = Math.sign(offset);
          const staged = absOffset > VISIBLE_HALF;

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
                transform: `translate3d(${translateX}px, 0, ${translateZ}px) rotateY(${rotateY}deg) scale(${scale})`,
                filter: staged
                  ? "none"
                  : absOffset > 0
                    ? `blur(${Math.min(absOffset * 0.7, 2)}px)`
                    : "none",
                opacity: staged ? 0 : opacity,
                zIndex,
                // Staged: hold `visibility` until the fade-out finishes, so a
                // departing card fades instead of blinking away. Visible: no
                // delay, so an arriving card is lit from its first frame.
                transition: `transform 180ms ${EASE}, opacity 180ms ${EASE}, filter 180ms ${EASE}, visibility 0s${staged ? " 180ms" : ""}`,
                backfaceVisibility: "hidden",
                WebkitBackfaceVisibility: "hidden",
                willChange: "transform, opacity",
                transformStyle: "preserve-3d",
                // `visibility: hidden` alone also takes the staged card out of
                // painting, hit-testing and the tab order.
                visibility: staged ? "hidden" : undefined,
                contentVisibility: staged ? "hidden" : undefined,
                contain: "layout paint",
                pointerEvents: staged ? "none" : undefined,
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
      </section>
      {/* Active Theme Spotlight */}
      {activeTheme && (
        <div className="mt-8 flex flex-col items-center text-center gap-1.5">
          <div className="flex items-center gap-2.5">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--sat-text-primary)] select-none drop-shadow-md">
              {activeTheme.label}
            </h2>
            <Badge
              variant="outline"
              className="text-[11px] uppercase tracking-wide font-medium bg-[var(--sat-surface-2)] text-[var(--sat-text-muted)] border-[var(--sat-layout-border)]"
            >
              {activeTheme.mode}
            </Badge>
          </div>
          {activeTheme.description && (
            <p className="text-xs text-[var(--sat-text-muted)] max-w-sm select-none">
              {activeTheme.description}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
