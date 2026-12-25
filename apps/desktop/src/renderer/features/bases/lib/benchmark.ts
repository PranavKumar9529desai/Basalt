/**
 * Bases (`.base`) benchmark spec (ADR-045).
 *
 * Drives the live `BasesView` composition through real user gestures and
 * the imperative workspace mounts over tier-scaled vault fixtures, recording end-to-end
 * Rust/IPC/React/paint windows into `benchTrace`.
 */
import { benchTrace } from "@workspace/benchmarks/openTrace";
import type {
  MountPhase,
  SurfaceSpec,
  TierDef,
} from "@workspace/benchmarks/spec";
import { frame } from "@workspace/ui/components/benchmarkTiming";
import {
  drainBasesFrames,
  getBasesRenderSeq,
  setBasesStageMarker,
  waitForBasesReady,
} from "./benchHook";
import {
  activeBaseSection,
  BASES_DEFAULT_TIER_SIZES,
  coldOpenRepsForSize,
  coldOpenWarmupForSize,
  ensureBasesFixtureSeeded,
  nextRepIndex,
  openMenuAndClickItem,
  resetSearchFilterInteraction,
  resetTraceRunIfNeeded,
  runSearchFilterInteraction,
  type BasesBenchFixture,
  type BasesBenchLeaf,
} from "./benchmarkFixtures";

let activeColdWarmup: number | undefined;
let activeColdReps: number | undefined;

const openColdMountPhase: MountPhase = {
  kind: "mount",
  id: "open-cold",
  budgetMs: 150,
  note: "run_base IPC + Rust evaluation + BasesView mount + first paint",
  get warmup() {
    return activeColdWarmup;
  },
  get reps() {
    return activeColdReps;
  },
};

export const basesBenchSpec: SurfaceSpec<BasesBenchLeaf, BasesBenchFixture> = {
  mount: async (h, fixture) => {
    await resetTraceRunIfNeeded(fixture.id);
    const { basePath } = await ensureBasesFixtureSeeded(h, fixture);
    const rep = nextRepIndex();
    const afterSeq = getBasesRenderSeq();
    const readyPromise = waitForBasesReady(basePath, 20_000, {
      minRows: Math.min(fixture.size, 200),
      afterSeq,
    });

    setBasesStageMarker((label) => benchTrace.mark(label));
    benchTrace.beginWindow({ tier: fixture.id, phase: "open-cold", rep });
    try {
      await h.openStored(basePath, {
        viewType: "base",
        title: fixture.baseName,
      });
      const ready = await readyPromise;
      await frame();
      benchTrace.mark("first-paint");
      return { path: basePath, size: ready.rowCount };
    } finally {
      setBasesStageMarker(null);
      await benchTrace.endWindow({ rows: fixture.size });
    }
  },

  unmount: async () => {
    await drainBasesFrames();
  },

  tiers: BASES_DEFAULT_TIER_SIZES.map((size): TierDef<BasesBenchFixture> => ({
    id: `${size}-rows`,
    build: () => {
      activeColdWarmup = coldOpenWarmupForSize(size);
      activeColdReps = coldOpenRepsForSize(size);
      return {
        id: `${size}-rows`,
        size,
        folderName: `bench-bases-${size}`,
        baseName: `bench-bases-${size}.base`,
        seeded: false,
      };
    },
  })),

  phases: [
    openColdMountPhase,
    {
      id: "search-filter",
      settleMs: 50,
      reset: async (ctx) => {
        await resetSearchFilterInteraction(ctx.leaf!.path);
      },
      run: async (ctx) => {
        await runSearchFilterInteraction(ctx.leaf!.path, "alpha");
      },
      note: "debounced Search this view filter + run_base + paint",
    },
    {
      id: "switch-cards",
      settleMs: 50,
      reset: async (ctx) => {
        const root = activeBaseSection();
        const trigger = root.querySelector<HTMLElement>("button");
        if (trigger && (trigger.textContent ?? "").includes("Cards View")) {
          const afterSeq = getBasesRenderSeq();
          const settled = waitForBasesReady(ctx.leaf!.path, 15_000, {
            viewType: "table",
            afterSeq,
          });
          await openMenuAndClickItem(trigger, "Table View");
          await settled;
        }
      },
      run: async (ctx) => {
        const root = activeBaseSection();
        const trigger = root.querySelector<HTMLElement>("button");
        const afterSeq = getBasesRenderSeq();
        const settled = waitForBasesReady(ctx.leaf!.path, 15_000, {
          viewType: "cards",
          afterSeq,
        });
        await openMenuAndClickItem(trigger, "Cards View");
        await settled;
      },
      note: "switch .base view from Table to Cards",
    },
  ],
};
