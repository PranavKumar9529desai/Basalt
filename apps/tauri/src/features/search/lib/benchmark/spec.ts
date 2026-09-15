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
 * Declarative SurfaceSpec (ADR-053): the kernel owns warmup/reps, the
 * commit+paint timing physics, and the completion restore. Safety: bypasses
 * `runSearch` entirely (no invoke, no Rust side effects).
 */
import type { SurfaceSpec } from "@workspace/benchmarks";
import { useSearchStore } from "../../store";
import type { FileMatch } from "../../types";
import { buildResults, DEFAULT_TIERS } from "./fixtures";
import { QUERY, TYPE_PREFIXES } from "./scenarios";

export interface SearchFixture {
  files: FileMatch[];
  totalHits: number;
}

const CLOSED = {
  isSearchOpen: false,
  searchQuery: "",
  searchResults: [] as never[],
  searchTotalHits: 0,
  searchSelectedIndex: 0,
  isSearchLoading: false,
};
export const searchBenchSpec: SurfaceSpec<unknown, SearchFixture> = {
  mount: async (_h, fixture) => {
    useSearchStore.setState({
      isSearchOpen: true,
      searchQuery: QUERY,
      searchResults: fixture.files,
      searchTotalHits: fixture.totalHits,
      searchSelectedIndex: 0,
      isSearchLoading: false,
    });
    return {};
  },

  unmount: async () => {
    useSearchStore.setState(CLOSED);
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
      run: (ctx) => {
        const { files } = ctx.fixture;
        useSearchStore.setState({
          searchResults: ctx.i % 2 === 0 ? files : files.map((f) => ({ ...f })),
        });
      },
    },

    // Arrow-key navigation within the same file's match block (preview
    // already mounted — no preview reload).
    {
      id: "nav-same-file",
      run: (ctx) => {
        const gi = ctx.i % 2 === 0 ? 3 : ctx.fixture.files.length - 5;
        useSearchStore.setState({ searchSelectedIndex: gi });
      },
    },

    // Arrow-key navigation across the file boundary (forces a preview
    // reload of the new result).
    {
      id: "nav-cross-file",
      run: (ctx) => {
        const gi =
          ctx.i % 2 === 0
            ? ctx.fixture.files.length - 1
            : ctx.fixture.files.length;
        useSearchStore.setState({ searchSelectedIndex: gi });
      },
    },

    // Real typing path: setSearchQuery also resets searchSelectedIndex to 0,
    // which re-selects the first result and reloads its preview — the honest
    // keystroke cost through the real input handler.
    {
      id: "keystroke",
      run: (ctx) => {
        useSearchStore.getState().setSearchQuery(
          TYPE_PREFIXES[ctx.i % TYPE_PREFIXES.length],
        );
      },
    },
  ],
};