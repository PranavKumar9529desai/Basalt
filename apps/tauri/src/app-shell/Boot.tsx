/**
 * Boot — Workspace initialization boundary.
 *
 * Architecture: This component owns the ONE-TIME initialization of all features.
 * It receives the raw BootResult from the Rust backend and orchestrates:
 *   1. Settings hydration (initSettings)
 *   2. Tab persistence restore (useTabPersistence)
 *
 * After initialization, all components read from Zustand stores directly.
 * BootResult is a SEED, not a runtime dependency — it flows through here
 * exactly once and is never stored in a Zustand store (no dual source of truth).
 *
 * This component renders Shell as its ONLY child, passing the full
 * boot object so Shell can seed useVaultTree(boot.tree). On the `boot`
 * path the tree is intentionally empty (slim IPC); useVaultTree hydrates
 * via get_vault_tree after mount. The boot object is NOT stored — it's
 * consumed and discarded.
 *
 * Note: Command registration for vault actions (app:new-file, app:delete-file)
 * stays in Shell because those commands depend on `controller` from
 * useWorkspace, which is a runtime hook result — not boot data.
 */
import { useEffect, useLayoutEffect, useRef } from "react";

import type { BootResult } from "../features/vault";
import { initSettings } from "../features/settings";
import { useTabPersistence } from "../features/tabs";
import { ttiMark, forceLayoutFlush, writeTtiReport } from "./tti";
import { Shell } from "./Shell";

interface BootProps {
  boot: BootResult;
}

export function Boot({ boot }: BootProps) {
  const initializedRef = useRef(false);

  // Hydrate before the first browser paint, but after Boot has committed. A
  // render must stay pure: initSettings notifies AppearanceEffects through
  // Zustand and would otherwise update a sibling while Boot is rendering.
  useLayoutEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;
    initSettings(boot.settings);
  }, [boot.settings]);

  // Restores the previous session's tab layout from boot.workspace on mount,
  // then debounces saves back to Rust on structural mutations.
  // Needs boot.workspace to seed the hydration — cannot be moved to stores.
  useTabPersistence({ workspace: boot.workspace });

  // TTI instrumentation. The native window is visible immediately and the
  // inline HTML splash covers the gap before React mounts, so there is no
  // asynchronous window.show() round-trip on the critical path.
  useEffect(() => {
    ttiMark("mount_effect");
    // Keep the existing report schema meaningful: visible=true means the
    // reveal milestone is reached when the React workspace mounts.
    ttiMark("show_resolved");
    // Occupancy probe: a setTimeout(0) chain queued alongside the rAF below.
    // Both leave the same commit — a fast timeout stamp means the main thread
    // was idle and the commit→frame1 window was spent waiting for vsync; a
    // slow one means it was blocked on render/effects.
    let probe1 = 0;
    let probe2 = 0;
    probe1 = window.setTimeout(() => {
      ttiMark("frame1_task0");
      probe2 = window.setTimeout(() => ttiMark("frame1_task1"), 0);
    }, 0);

    // First 5 frames' timestamps — inter-arrival exposes scheduling stalls
    // past frame1 (long task pushes a frame over a vsync).
    const rafIds: number[] = [];
    let frame = 0;
    const step = () => {
      ttiMark(`raf_frame${frame + 1}`);
      if (frame === 0) {
        // rAF fires pre-layout, so frame1_start here marks the render-frame
        // begin; forceLayoutFlush moves first-frame style+layout onto the
        // measured path, splitting the commit→paint window (tti.ts rows).
        ttiMark("frame1_start");
        forceLayoutFlush();
        ttiMark("frame1_layout");
        ttiMark("workspace_painted");
        void writeTtiReport({
          status: boot.status,
          note_count: boot.note_count,
          timings: boot.timings,
        });
        // Overlay chunks (search/quick-switcher/settings) are lazy — pull
        // them from disk during idle so first open is instant. Import the
        // leaf modules directly: the feature barrels are entry-resident, and
        // dynamically importing them would pin every re-export in the entry.
        const idle =
          window.requestIdleCallback ??
          ((cb: () => void) => setTimeout(cb, 200));
        idle(() => {
          void import("../features/search/components/QuickSwitcher");
          void import("../features/search/components/SearchModal");
          void import("../features/settings/lib/registrations");
        });
      }
      frame += 1;
      if (frame < 5) rafIds.push(requestAnimationFrame(step));
    };
    rafIds.push(requestAnimationFrame(step));

    return () => {
      window.clearTimeout(probe1);
      window.clearTimeout(probe2);
      for (const id of rafIds) cancelAnimationFrame(id);
    };
  }, [boot]);

  // Shell is a pure layout — reads from stores, receives boot for
  // vault tree initialization (useVaultTree needs boot.tree).
  return <Shell boot={boot} />;
}
