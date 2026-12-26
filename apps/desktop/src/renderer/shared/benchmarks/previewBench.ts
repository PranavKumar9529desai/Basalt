import { benchTrace } from "@workspace/benchmarks/openTrace";
import type { SurfaceSpec } from "@workspace/benchmarks/spec";
import { subscribePreviewEvents, type PreviewTraceEvent } from "@workspace/ui/components/preview";
import { getAppRuntime } from "../actions/appRuntimeRef";
import { leafPath } from "../actions/workspaceLeaves";
import {
  buildPreviewFixture,
  type PreviewFixture,
  type PreviewTierId,
} from "./previewFixtures";

export interface PreviewBenchMounted {
  fixture: PreviewFixture;
  disposeObserver: () => void;
  settledCount: () => number;
  resetSettledCount: () => void;
}

const HEAVY_TIERS: ReadonlySet<PreviewTierId> = new Set<PreviewTierId>([
  "drawing",
  "markdown-heavy",
  "mixed-folder",
]);

const TIER_DEFS: Array<{ id: PreviewTierId; label: string }> = [
  { id: "markdown", label: "Markdown (120 notes)" },
  { id: "markdown-heavy", label: "Markdown heavy (60 notes)" },
  { id: "canvas", label: "Canvas (40 files)" },
  { id: "drawing", label: "Drawing (30 files)" },
  { id: "kanban", label: "Kanban (40 notes)" },
  { id: "calendar", label: "Calendar (40 notes)" },
  { id: "image", label: "Image (40 assets)" },
  { id: "mixed-folder", label: "Mixed folder (120 items)" },
];

function nextRaf(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
  });
}

async function waitForPreviewsSettled(
  mounted: PreviewBenchMounted | undefined,
  minSettled: number,
  timeoutMs = 5000,
): Promise<void> {
  if (!mounted) return;
  const deadline = performance.now() + timeoutMs;
  while (mounted.settledCount() < minSettled && performance.now() < deadline) {
    await nextRaf();
  }
  await nextRaf();
}

function findFolderScrollContainer(): HTMLElement | null {
  return (
    document.querySelector<HTMLElement>(
      '[role="grid"][aria-label="Folder contents"]',
    ) ??
    document.querySelector<HTMLElement>("[data-folder-base-scroll]") ??
    document.querySelector<HTMLElement>("[data-bases-cards-scroll]") ??
    document.querySelector<HTMLElement>(".bases-cards-grid")
  );
}

export const documentPreviewBenchSpec: SurfaceSpec<
  PreviewBenchMounted,
  PreviewFixture
> = {
  tiers: TIER_DEFS.map((t) => ({
    id: t.id,
    label: t.label,
    reps: HEAVY_TIERS.has(t.id) ? 2 : 3,
    warmup: 1,
    build: () => buildPreviewFixture(t.id),
    dispose: (fixture: PreviewFixture) => fixture.dispose(),
  })),
  mount: async (_h, fixture) => {
    let settled = 0;
    let firstSettledMarked = false;
    const disposeObserver = subscribePreviewEvents((event: PreviewTraceEvent) => {
      if (event.stage === "settled") {
        settled += 1;
        if (!firstSettledMarked) {
          firstSettledMarked = true;
          benchTrace.mark("first-preview-settled");
        }
      }
      benchTrace.mark(`preview:${event.stage}`);
    });

    getAppRuntime()?.workspace.getLeaf({
      viewType: "base",
      state: { path: `folder://${fixture.folderPath}`, title: fixture.tierId },
      newTab: true,
    });
    await nextRaf();

    return {
      fixture,
      disposeObserver,
      settledCount: () => settled,
      resetSettledCount: () => {
        settled = 0;
        firstSettledMarked = false;
      },
    };
  },
  unmount: async (mounted) => {
    mounted.disposeObserver();
    getAppRuntime()?.app.search?.setState({
      isSearchOpen: false,
      searchQuery: "",
      searchResults: [],
      searchTotalHits: 0,
      searchSelectedIndex: 0,
    });
  },
  phases: [
    {
      id: "open-cold",
      kind: "mount",
      budgetMs: 150,
    },
    {
      id: "open-warm",
      kind: "interaction",
      budgetMs: 50,
      reset: async (ctx) => {
        const workspace = getAppRuntime()?.workspace;
        const folderUri = `folder://${ctx.fixture.folderPath}`;
        const existing = workspace
          ?.getAllLeaves()
          .find((leaf) => leafPath(leaf) === folderUri);
        if (existing) {
          workspace!.closeLeaf(existing);
          await nextRaf();
        }
        ctx.leaf?.resetSettledCount();
      },
      run: async (ctx) => {
        getAppRuntime()?.workspace.getLeaf({
          viewType: "base",
          state: {
            path: `folder://${ctx.fixture.folderPath}`,
            title: ctx.fixture.tierId,
          },
          newTab: true,
        });
        await waitForPreviewsSettled(ctx.leaf, 1);
      },
    },
    {
      id: "scroll-sweep-cold",
      kind: "interaction",
      budgetMs: 250,
      reset: async (ctx) => {
        ctx.leaf?.resetSettledCount();
      },
      run: async (ctx) => {
        const scroller = findFolderScrollContainer();
        if (scroller) {
          const maxScroll = Math.max(
            0,
            scroller.scrollHeight - scroller.clientHeight,
          );
          for (let step = 1; step <= 5; step += 1) {
            scroller.scrollTop = (maxScroll * step) / 5;
            await nextRaf();
          }
        }
        await waitForPreviewsSettled(ctx.leaf, 1);
      },
    },
    {
      id: "scroll-sweep-warm",
      kind: "interaction",
      budgetMs: 80,
      reset: async (ctx) => {
        ctx.leaf?.resetSettledCount();
      },
      run: async (ctx) => {
        const scroller = findFolderScrollContainer();
        if (scroller) {
          const maxScroll = Math.max(
            0,
            scroller.scrollHeight - scroller.clientHeight,
          );
          for (let step = 1; step <= 5; step += 1) {
            scroller.scrollTop = (maxScroll * step) / 5;
            await nextRaf();
          }
        }
        await waitForPreviewsSettled(ctx.leaf, 1);
      },
    },
    {
      id: "search-switch-cold",
      kind: "interaction",
      budgetMs: 50,
      reset: async (ctx) => {
        ctx.leaf?.resetSettledCount();
        getAppRuntime()?.app.search?.setState({
          isSearchOpen: true,
          searchQuery: "bench",
          searchResults: ctx.fixture.searchResults,
          searchTotalHits: ctx.fixture.searchResults.length,
          searchSelectedIndex: 0,
          isSearchLoading: false,
        });
      },
      run: async (ctx) => {
        const count = Math.min(5, ctx.fixture.searchResults.length);
        for (let i = 0; i < count; i += 1) {
          getAppRuntime()?.app.search?.setState({ searchSelectedIndex: i });
          await nextRaf();
        }
        await waitForPreviewsSettled(ctx.leaf, 1);
      },
    },
    {
      id: "search-switch-warm",
      kind: "interaction",
      budgetMs: 16.67,
      reset: async (ctx) => {
        ctx.leaf?.resetSettledCount();
        getAppRuntime()?.app.search?.setState({
          isSearchOpen: true,
          searchQuery: "bench",
          searchResults: ctx.fixture.searchResults,
          searchTotalHits: ctx.fixture.searchResults.length,
          searchSelectedIndex: 0,
          isSearchLoading: false,
        });
      },
      run: async (ctx) => {
        const count = Math.min(5, ctx.fixture.searchResults.length);
        for (let i = 0; i < count; i += 1) {
          getAppRuntime()?.app.search?.setState({ searchSelectedIndex: i });
          await nextRaf();
        }
        await waitForPreviewsSettled(ctx.leaf, 1);
      },
    },
  ],
};
