/**
 * Theme-carousel benchmark (ADR-045) — the real browsing path: open the picker
 * through `useLiveThemePreviewStore`, then drive capture-phase `keydown`
 * events through `useThemePickerNavigation`.
 *
 * `open` is a cold mount (the kernel remounts per rep); `step` is one
 * deliberate arrow tap — the headline commit+paint row; `tap-storm` fires ten
 * taps in separate tasks with nothing settled: the fastest cadence a human can
 * produce, and the one the auto-repeat floor deliberately does NOT throttle
 * (held-key pacing is policy, covered by the hook's own unit test).
 *
 * Nothing is persisted (browsing never calls `setSetting`); `unmount` restores
 * the user's theme on the DOM. Target: `step` paint p95 < 16.67 ms; tap-storm
 * ≈ its frame count.
 */
import type { SurfaceSpec } from "@workspace/benchmarks/spec";
import { frame } from "@workspace/ui/components/benchmarkTiming";
import { themes, type ThemeId } from "@workspace/theme/manifest";
import { THEME_PICKER_MODAL_ID } from "./theme-transition";
import type { LiveThemePreviewStore } from "./liveThemePreviewCore";

export interface ThemeCarouselFixture {
  /** Theme the picker opens on (any id in the manifest). */
  startThemeId: ThemeId;
}

const STEP_COUNT = 10;

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** One real forward tap through `useThemePickerNavigation` (window capture).
 *  Deliberate taps (`repeat: false`) — the auto-repeat floor is what a HELD key
 *  hits, and it is covered by the hook's own unit test. */
function tapNext(): void {
  window.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "ArrowRight",
      bubbles: true,
      cancelable: true,
    }),
  );
}

/** The picker is a lazy overlay (app-shell/Overlays) — wait for its node. */
async function waitForModal(deadlineMs: number): Promise<void> {
  const deadline = performance.now() + deadlineMs;
  while (performance.now() < deadline) {
    if (document.getElementById(THEME_PICKER_MODAL_ID)) return;
    await sleep(16);
  }
  throw new Error(
    "theme picker did not mount — a workspace must be open (app-shell/Overlays owns the modal)",
  );
}

export function createThemeCarouselBenchSpec(
  host: { readonly themePreview: LiveThemePreviewStore },
): SurfaceSpec<ThemeCarouselFixture, ThemeCarouselFixture> {
  return {
  mount: async (_h, fixture) => {
    host.themePreview.getState().open(fixture.startThemeId);
    await waitForModal(5_000);
    await frame();
    return fixture;
  },

  unmount: async () => {
    // revert() puts the pre-open theme back on the DOM and closes the picker;
    // close() is the belt-and-braces store reset if open() never landed.
    host.themePreview.getState().revert();
    host.themePreview.getState().close();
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
      run: tapNext,
      note: "one arrow tap: candidate update + card window slide",
    },
    {
      id: "tap-storm",
      note: `${STEP_COUNT} taps, one per task, nothing settled — budget ≈ ${STEP_COUNT} frames + gate overhead`,
      // Ten taps cannot finish inside one frame: judge it against its own
      // ≈10-frame budget (plus a little gate overhead), not 16.67ms.
      budgetMs: STEP_COUNT * 16.67 + 16.67,
      run: async () => {
        for (let i = 0; i < STEP_COUNT; i += 1) {
          tapNext();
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
}
