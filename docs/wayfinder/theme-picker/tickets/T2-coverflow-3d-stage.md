# T2: Coverflow 3D Perspective Stage

- **Type**: prototype
- **Status**: closed
- **Blocked by**: [T1: Live Miniature Workspace Preview Card](T1-preview-card-micro-canvas.md)

## Question

How should the 3D perspective carousel stage be structured in CSS transforms (`perspective`, `rotateY`, `translateZ`, `scale`, `opacity`) for smooth 60fps keyboard-driven transitions?

## Context & Details

The signature visual element of the Omarchy theme picker is its coverflow carousel:

1. **Perspective Container**:
   - `perspective: 1000px` to `1200px` with `transform-style: preserve-3d`.
   - Centered viewport with `overflow: visible` or bounded overflow.
2. **Card Positioning & Math**:
   - For an index offset `offset = index - activeIndex`:
     - If `offset === 0` (Active / Spotlight):
       - `transform: translate3d(0, 0, 0) rotateY(0deg) scale(1)`
       - `opacity: 1`, `z-index: 50`
       - Glowing or high-contrast border.
     - If `offset < 0` (Cards to the left):
       - `transform: translate3d(${offset * spacing}px, 0, -${Math.abs(offset) * 120}px) rotateY(${Math.min(45, Math.abs(offset) * 35)}deg) scale(${1 - Math.abs(offset) * 0.12})`
       - `opacity: ${Math.max(0.2, 1 - Math.abs(offset) * 0.25)}`
       - `z-index: ${50 - Math.abs(offset)}`
     - If `offset > 0` (Cards to the right):
       - Symmetrical positive `rotateY` opposite angle.
3. **Performance**:
   - Limit rendered / animated cards to active ± 3 (or ± 4) so DOM overhead is minimal.
   - Use CSS transitions or framer-motion / spring curves for fluid inertia when tapping arrow keys.
   - `will-change: transform, opacity`.
4. **Theme Title Display**:
   - Underneath the focused card: Large, confident theme name display (matching "Solitude" in the Omarchy screenshot), mode badge (light/dark), and description.

## Deliverable

A `<ThemeCarousel />` container that accepts a list of themes and the active index, arranging preview cards along a 3D perspective curve with smooth animations.

## Resolution

- Implemented `ThemeCarousel` in `packages/ui/src/components/theme-preview/ThemeCarousel.tsx`.
- 3D perspective stage with `perspective: 1100px`, `transformStyle: preserve-3d`.
- Geometric curve:
  - Center card: elevated `scale(1)`, `rotateY(0deg)`, `translateZ(40px)`, active glow ring.
  - Flanking cards: angled at `rotateY(-sign * 38deg)`, `translateZ(-absOffset * 85px)`, depth-of-field blur (`blur(${absOffset * 0.8}px)`), and fading opacity.
  - Transitions: 360ms `cubic-bezier(0.22, 1, 0.36, 1)` with `will-change: transform, opacity, filter`.
- Render pruning: windowed to activeIndex ± 4 to maintain 60+ FPS regardless of theme list size.
- Includes spotlight typography: theme title, mode badge pill, description, and interactive stepper dots.
- Exported via `@workspace/ui/components/theme-preview`.
- Unit tests verified in `packages/ui/src/components/theme-preview/ThemeCarousel.test.tsx`.
- **Amended 2026-09-26 (perf).** Browsing lag on the dev server: the window is
  `VISIBLE_HALF` ± 2 plus one staged slot each side (mounted, hidden and inert
  one step before it enters the band, so no card ever mounts inside the visible
  fan); transitions tightened from 200/160ms to 150ms `cubic-bezier(0.2, 0, 0, 1)`
  — i.e. this file's 360ms `cubic-bezier(0.22, 1, 0.36, 1)` line above is
  superseded; the 40px-blur shadow rides the selected card only (flank cards
  `shadow-md`). `will-change` is unchanged from the original. Measured by
  `dev:bench:theme-carousel`.
