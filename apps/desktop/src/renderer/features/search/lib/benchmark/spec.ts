/**
 * Search modal benchmark spec — the frontend counterpart of the criterion
 * `basalt-search` benches (the Rust benches prove the raw index is fast; this
 * proves the React modal is fast at shipping those results to pixels).
 *
 * Drives the REAL SearchModal composition through `useSearchStore` with
 * deterministic synthetic result sets. Lives on the live modal — the dialog
 * briefly shows synthetic results during a run, same as the editor benchmark
 * briefly swaps in a synthetic document.
 *
 * Declarative SurfaceSpec (ADR-045): the kernel owns warmup/reps, the
 * commit+paint timing physics, and the completion restore. Safety: bypasses
 * `runSearch` entirely (no invoke, no Rust side effects).
 */
import type { SurfaceSpec } from "@workspace/benchmarks/spec";
import type { SearchController } from "../searchController";
import type { FileMatch } from "../../types";
import { buildResults, DEFAULT_TIERS } from "./fixtures";
import { QUERY, TYPE_PREFIXES } from "./scenarios";

export interface SearchFixture {
  files: Array<FileMatch & { content: string }>;
  totalHits: number;
}

/** Tiers whose fixture files have been materialized on disk this session
 *  (keyed by files[0].title + totalHits — space in the fixture is everything
 *  the preview read needs; the kernel deletes the files per tier). The mount
 *  runs per rep, but each tier's build() is the SAME fixture object — the
 *  latch prevents re-creating (create_note rejects existing names) and keeps
 *  the cold-open window free of file writes. */
const preparedTiers = new Set<string>();

const CLOSED = {
  isSearchOpen: false,
  searchQuery: "",
  searchResults: [] as never[],
  searchTotalHits: 0,
  searchSelectedIndex: 0,
  isSearchLoading: false,
};
export const searchBenchSpec: SurfaceSpec<unknown, SearchFixture> = {
  mount: async (h, fixture) => {
    // Materialize the preview backing files once per tier: the fixture rows
    // reference bench-000.md etc. which must EXIST for the modal's preview
    // pane (open_note IPC). writeFixtureFile is tier-lifetime (the kernel
    // deletes them at tier end, never between reps) and we rewrite the
    // fixture paths to the ABSOLUTE paths create_note returned — the preview
    // opens by path, and relative paths resolve against the process CWD, not
    // the vault root. Files on disk = the synthetic result set is real.
    const tierKey = `${fixture.files[0].title}:${fixture.totalHits}`;
    if (!preparedTiers.has(tierKey)) {
      for (const f of fixture.files) {
        f.path = await h.writeFixtureFile(f.path, f.content);
      }
      preparedTiers.add(tierKey);
    }
    const search = (h as { search?: SearchController }).search;
    search?.setState({
      isSearchOpen: true,
      searchQuery: QUERY,
      searchResults: fixture.files,
      searchTotalHits: fixture.totalHits,
      searchSelectedIndex: 0,
      isSearchLoading: false,
    });
    return { search };
  },
  unmount: async (h) => {
    (h as { search?: SearchController }).search?.setState(CLOSED);
  },

  tiers: DEFAULT_TIERS.map((t) => ({
    id: t.name,
    build: () => {
      const files = buildResults(t);
      return { files, totalHits: files.length * t.matchesPerFile };
    },
  })),

  phases: [
    { kind: "mount", id: "open-cold" },

    // Full result-set swap (typing a query that replaces everything).
    {
      id: "install",
      settleMs: 50,
      run: (ctx) => {
        const { files } = ctx.fixture;
        (ctx as unknown as { search?: SearchController }).search?.setState({
          searchResults: ctx.i % 2 === 0 ? files : files.map((f) => ({ ...f })),
        });
      },
    },

    // Arrow-key navigation within the same file's match block (preview
    // already mounted — no preview reload).
    {
      id: "nav-same-file",
      // Product target from docs/benchmark-stats.md: ≤ 16ms.
      budgetMs: 16.67,
      settleMs: 50,
      run: (ctx) => {
        const gi = ctx.i % 2 === 0 ? 3 : ctx.fixture.files.length - 5;
        (ctx as unknown as { search?: SearchController }).search?.setState({ searchSelectedIndex: gi });
      },
    },

    // Arrow-key navigation across the file boundary (forces a preview
    // reload of the new result).
    {
      id: "nav-cross-file",
      // Product target from docs/benchmark-stats.md: ≤ 16ms.
      budgetMs: 16.67,
      // Cross-file nav reloads the preview via real IPC — a rep gap above
      // the preview load lets each sample start from a settled modal.
      settleMs: 250,
      run: (ctx) => {
        const gi =
          ctx.i % 2 === 0
            ? ctx.fixture.files.length - 1
            : ctx.fixture.files.length;
        (ctx as unknown as { search?: SearchController }).search?.setState({ searchSelectedIndex: gi });
      },
    },

    // Real typing path: setSearchQuery also resets searchSelectedIndex to 0,
    // which re-selects the first result and reloads its preview — the honest
    // keystroke cost through the real input handler.
    {
      id: "keystroke",
      // Product target from docs/benchmark-stats.md: ≤ 16ms.
      budgetMs: 16.67,
      // Human typing cadence: >= the modal's 200ms debounce so each rep is
      // a discrete keystroke into a settled modal, not a machine-gun burst.
      // (runSearch itself is intentionally bypassed — synthetic results —
      // so this measures input → list/preview response, not Rust search.)
      settleMs: 220,
      run: (ctx) => {
        (ctx as unknown as { search?: SearchController }).search
          ?.getState()
          .setSearchQuery(TYPE_PREFIXES[ctx.i % TYPE_PREFIXES.length]);
      },
    },
  ],
};
