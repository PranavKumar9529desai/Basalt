/**
 * Bases (`.base`) and Virtual Folder View (`folder://`) benchmark specs (ADR-045).
 *
 * Drives the live `BasesView` composition through real user gestures and
 * `useTabsStore` mounts over tier-scaled vault fixtures, recording end-to-end
 * Rust/IPC/React/paint windows into `benchTrace`.
 */
import { queries } from "@workspace/platform";
import { folderUriFor } from "@workspace/utils";
import {
  benchTrace,
  frame,
  type MountPhase,
  type SurfaceSpec,
  type TierDef,
} from "@workspace/benchmarks";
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
  ensureFolderFixtureSeeded,
  nextRepIndex,
  openMenuAndClickItem,
  resetSearchFilterInteraction,
  resetTraceRunIfNeeded,
  runSearchFilterInteraction,
  type BasesBenchFixture,
  type BasesBenchLeaf,
  type FolderBaseBenchFixture,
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

  tiers: BASES_DEFAULT_TIER_SIZES.map(
    (size): TierDef<BasesBenchFixture> => ({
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
    }),
  ),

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

export const folderBaseBenchSpec: SurfaceSpec<
  BasesBenchLeaf,
  FolderBaseBenchFixture
> = {
  mount: async (h, fixture) => {
    await resetTraceRunIfNeeded(fixture.id);
    const folderPath = await ensureFolderFixtureSeeded(h, fixture);
    const uri = folderUriFor(folderPath);
    const rep = nextRepIndex();
    const afterSeq = getBasesRenderSeq();
    const readyPromise = waitForBasesReady(uri, 20_000, {
      minRows: Math.min(fixture.size, 200),
      afterSeq,
    });

    setBasesStageMarker((label) => benchTrace.mark(label));
    benchTrace.beginWindow({ tier: fixture.id, phase: "open-cold", rep });
    try {
      await h.openStored(uri, {
        viewType: "base",
        title: fixture.folderName,
      });
      const ready = await readyPromise;
      await frame();
      benchTrace.mark("first-paint");
      return { path: uri, size: ready.rowCount };
    } finally {
      setBasesStageMarker(null);
      await benchTrace.endWindow({ entries: fixture.size });
    }
  },

  unmount: async (leaf) => {
    const folderPath = leaf.path.replace(/^folder:\/\//, "");
    await queries.reset_folder_base({ path: folderPath }).catch(() => {});
    await drainBasesFrames();
  },

  tiers: BASES_DEFAULT_TIER_SIZES.map(
    (size): TierDef<FolderBaseBenchFixture> => ({
      id: `${size}-entries`,
      build: () => {
        activeColdWarmup = coldOpenWarmupForSize(size);
        activeColdReps = coldOpenRepsForSize(size);
        return {
          id: `${size}-entries`,
          size,
          folderName: `bench-folder-base-${size}`,
          seeded: false,
        };
      },
    }),
  ),

  phases: [
    openColdMountPhase,
    {
      id: "switch-list",
      settleMs: 50,
      reset: async (ctx) => {
        const root = activeBaseSection();
        if (root.querySelector('[data-list-body]') || root.querySelector('[role="row"]')) {
          const afterSeq = getBasesRenderSeq();
          const settled = waitForBasesReady(ctx.leaf!.path, 15_000, {
            viewType: "cards",
            afterSeq,
          });
          await openMenuAndClickItem(
            root.querySelector<HTMLElement>('button[aria-label="View and sort"]'),
            "Grid",
          );
          await settled;
        }
      },
      run: async (ctx) => {
        const root = activeBaseSection();
        const afterSeq = getBasesRenderSeq();
        const settled = waitForBasesReady(ctx.leaf!.path, 15_000, {
          viewType: "list",
          afterSeq,
        });
        await openMenuAndClickItem(
          root.querySelector<HTMLElement>('button[aria-label="View and sort"]'),
          "List",
        );
        await settled;
      },
      note: "toggle folder view from Grid to List via WorkspaceDb patch",
    },
    {
      id: "sort-change",
      settleMs: 50,
      reset: async (ctx) => {
        const root = activeBaseSection();
        const afterSeq = getBasesRenderSeq();
        const settled = waitForBasesReady(ctx.leaf!.path, 15_000, { afterSeq });
        await openMenuAndClickItem(
          root.querySelector<HTMLElement>('button[aria-label="View and sort"]'),
          "Title",
        );
        await settled;
      },
      run: async (ctx) => {
        const root = activeBaseSection();
        const afterSeq = getBasesRenderSeq();
        const settled = waitForBasesReady(ctx.leaf!.path, 15_000, { afterSeq });
        await openMenuAndClickItem(
          root.querySelector<HTMLElement>('button[aria-label="View and sort"]'),
          "Last modified",
        );
        await settled;
      },
      note: "change folder sort order and persist to WorkspaceDb",
    },
    {
      id: "search-filter",
      settleMs: 50,
      reset: async (ctx) => {
        await resetSearchFilterInteraction(ctx.leaf!.path);
      },
      run: async (ctx) => {
        await runSearchFilterInteraction(ctx.leaf!.path, "alpha");
      },
      note: "debounced Search this view filter inside folder:// + paint",
    },
  ],
};
