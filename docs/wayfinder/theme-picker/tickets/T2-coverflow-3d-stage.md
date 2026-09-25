# T2: Coverflow 3D Perspective Stage

- **Type**: prototype
- **Status**: open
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
