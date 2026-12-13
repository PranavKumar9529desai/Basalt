# Tab strip motion

- Status: accepted — amended by [ADR-0139](0139-unified-imperative-workspace-and-app-hub.md) §2.4: the tab strip is the imperative `WorkspaceTabs` header, so the measured-FLIP timings live in that strip's DOM motion rather than in the React `useTabReflow` seam. The timing, easing, rapid-close freeze and skip rules below stand unchanged.

Opening, closing and reordering a tab all animate on one measured-FLIP path: survivors move to their new slots in 140 ms, the closing tab survives only as a presentational overlay, and nothing in the store or the feature layer knows an animation exists. Only the pane tab strip is in scope; the dock strip is a fixed-size icon row with no reflow, and windowed stack mode renders no pills at all.

140 ms is the middle of the observed range for tab strips — Chromium's Cocoa strip animates tabs to their final position in 125 ms, Obsidian's stacked-tab slide defaults to 120 ms — and matches the existing `motion.fast`.

**Invariants:**
- **Cause.** Exactly three structural changes animate: a tab closes, a tab opens, tabs reorder. The trigger is the strip's tab-id sequence changing between commits, diffed in one `useLayoutEffect`. A window resize, an active-tab change, a theme or font change, or an overflow-window shift that does not change the sequence never animates. In-flight motion is cancelled and retargeted from the current visual position; rapid changes never queue.
- **Close.** Survivors translate to their new slots from an inverse transform, with width transitioning in the same beat. The closing tab is deleted from the model immediately; the strip renders an `aria-hidden` overlay of the removed pill for the duration, carrying no `role="tab"`, no focus target and no duplicate test id.
- **Open.** A tab inserted after the active tab takes its final slot at once and fades and scales in place (0.96→1) while survivors to its right slide right. An entry at the right edge — an overflow reveal, or an open when the active tab was last — slides in from the strip's clip edge instead.
- **Reorder.** The drop commits once; the moved pill and every survivor slide from their pre-drop slots. The pointer drag proxy is a separate title ghost, so no cursor-origin handoff is needed.
- **Timing and easing.** `motion.reflow` = 140 ms, `motion.easeOut` = `cubic-bezier(0.2, 0, 0, 1)`; exits share the 140 ms and reach zero opacity by roughly 70% of it. No stagger, no spring, no overshoot.
- **Rapid closure.** While the pointer is inside the strip, survivor widths are frozen so the next tab's close button lands under the cursor, and a click in the vacated slot closes the tab sliding into it. Widths settle when the pointer leaves the strip.
- **Skips.** No reflow when no visible pill survives (the empty-placeholder swap, a pane teardown), on first mount, or under `prefers-reduced-motion`, where the change is instant rather than shortened.
- **Seam.** All motion lives in `packages/ui/src/components/tabs/reflow/`: `geometry.ts` (pure rect→delta math and the unit-test surface), `useTabReflow.ts` (the deep module), `ClosingTab.tsx` (the overlay). The strip calls it with `{ stripRef, tabIds }` and receives `{ registerTab, closingTabs }`; the store, the feature wrapper and the view layer learn nothing. The single shared piece is `packages/ui/src/lib/reducedMotion.ts`, because that policy is already duplicated in `settings/lib/theme-transition.ts`.

**Rejected — do not reintroduce:** View Transitions (`startViewTransition` would snapshot the document root on every close, rasterize tab labels during width interpolation, and cannot express the rapid-close width freeze); a store-level closing flag or any animation-intent plumbing; a generic `packages/motion` framework for one consumer — promote `useTabReflow` only when a second list needs it; CSS width-collapse for the closing tab; cross-fading the editor when the active tab closes.

**Non-goals:** the dock strip, windowed stack tabs, the split-tree heal when a pane closes, overflow-window shifts caused by activating a tab, and reflow on window resize.
