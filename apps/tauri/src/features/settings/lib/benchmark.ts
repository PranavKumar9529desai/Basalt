/**
 * Theme-carousel benchmark spec (ADR-053) — drives the live picker through the
 * exact path a user feels while browsing themes.
 *
 * Phases:
 *   - open:      picker open — backdrop + the preview-card window mounted and
 *                painted (mount phase: the kernel remounts per rep, so every
 *                rep is a cold open);
 *   - step:      ONE deliberate arrow tap — `useThemePickerNavigation` →
 *                candidate update → the card window slides (commit + painted
 *                frame). This is the headline row;
 *   - step-back: the reverse step, as an asymmetry check (a forward step can
 *                hide cost behind a warm window edge);
 *   - tap-storm: ten taps in SEPARATE tasks, nothing settled in between — the
 *                fastest cadence a human can produce, and the worst case the
 *                nav engine's auto-repeat floor deliberately does NOT throttle.
 *                Row value is the whole burst, so its budget is frames, not
 *                16.67 ms (see the phase note).
 *
 * WHY it exists: the window is keyed by `theme.id`, so a step mounts one
 * ~160-node preview card (13 icon components, 131 `var(--sat-*)` utilities)
 * and unmounts another, while every card re-runs a transform/opacity
 * transition. Human impressions of that cost are unreliable — this surface
 * turns it into `step` paint p95 against the 16.67 ms frame budget, and the
 * tap-storm total against a frame count, so the staging (`MOUNT_HALF` — the
 * arriving card is mounted hidden, one step early) and the transition weight
 * have a number attached to them.
 *
 * Held-key auto-repeat is a POLICY question, not a cost one: the pacing floor
 * lives in `useThemePickerNavigation` and is covered by its unit test, so the
 * storm here drives deliberate taps — the case the floor intentionally lets
 * through.
 *
 * Drives the real seams, no test-only backdoor: `useLiveThemePreviewStore`
 * for open/revert and real capture-phase `keydown` events for the nav engine.
 * Nothing is persisted (browsing never calls `setSetting`), and `unmount`
 * restores the user's theme on the DOM.
 *
 * Target: `step` paint p95 < 16.67 ms; tap-storm ≈ its frame count.
 */
import { frame, type SurfaceSpec } from "@workspace/benchmarks";
import { themes, type ThemeId } from "@workspace/theme/manifest";
import { useLiveThemePreviewStore } from "./useLiveThemePreview";

export interface ThemeCarouselFixture {
  /** Theme the picker opens on (any id in the manifest). */
  startThemeId: ThemeId;
}

export interface ThemeCarouselLeaf {
  startThemeId: ThemeId;
}

const MODAL_ID = "basalt-theme-picker-modal";
const STEP_COUNT = 10;

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** One real arrow tap through `useThemePickerNavigation` (window capture).
 *  Deliberate taps (`repeat: false`) — the nav engine's auto-repeat floor is
 *  what a HELD key hits, and it is covered by the hook's own unit test. */
function pressArrow(key: "ArrowRight" | "ArrowLeft"): void {
  window.dispatchEvent(
    new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
  );
}

/** The picker is a lazy overlay (app-shell/Overlays) — wait for its node. */
async function waitForModal(deadlineMs: number): Promise<void> {
  const deadline = performance.now() + deadlineMs;
  while (performance.now() < deadline) {
    if (document.getElementById(MODAL_ID)) return;
    await sleep(16);
  }
  throw new Error(
    "theme picker did not mount — a workspace must be open (app-shell/Overlays owns the modal)",
  );
}

export const themeCarouselBenchSpec: SurfaceSpec<
  ThemeCarouselLeaf,
  ThemeCarouselFixture
> = {
  mount: async (_h, fixture) => {
    useLiveThemePreviewStore.getState().open(fixture.startThemeId);
    await waitForModal(5_000);
    await frame();
    return { startThemeId: fixture.startThemeId };
  },

  unmount: async () => {
    // revert() puts the pre-open theme back on the DOM and closes the picker;
    // close() is the belt-and-braces store reset if open() never landed.
    useLiveThemePreviewStore.getState().revert();
    useLiveThemePreviewStore.getState().close();
    await frame();
  },

  // One tier: the picker renders a fixed ±2 window no matter how many themes
  // exist, so the only fixture variable is the theme we start on. Anything
  // else the window cost would hide behind is a design constant, not a scale.
  tiers: [
    {
      id: `${themes.length}-themes`,
      build: () => ({ startThemeId: "dark" as ThemeId }),
    },
  ],

  reps: 20,

  phases: [
    {
      kind: "mount",
      id: "open",
      note: "picker open: card window mount + first painted frame",
    },
    {
      id: "step",
      // No reset: unlike canvas's accumulating node install, a step leaves no
      // residue — the work per step is identical at any index, and the index
      // drifting across reps only wraps the window at the manifest end.
      run: () => pressArrow("ArrowRight"),
      note: "one arrow-key step: candidate update + card window slide",
    },
    {
      id: "step-back",
      run: () => pressArrow("ArrowLeft"),
      note: "reverse step (asymmetry check)",
    },
    {
      id: "tap-storm",
      reps: 6,
      note: `${STEP_COUNT} taps, one per task, nothing settled — budget ≈ ${STEP_COUNT} frames + gate overhead`,
      run: async () => {
        for (let i = 0; i < STEP_COUNT; i += 1) {
          pressArrow("ArrowRight");
          // A separate task, like a fast tapper — deliberately NOT a settle:
          // the point is that the previous transition is still running.
          await sleep(0);
        }
        // rAF lands before this frame paints; stepAsync's trailing frame is the
        // one showing the last step's effect.
        await frame();
      },
    },
  ],
};
