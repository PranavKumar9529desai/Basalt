/**
 * Search modal benchmark — the frontend counterpart of the criterion
 * `basalt-search` benches (the Rust benches prove the raw index is fast; this
 * proves the React modal is fast at shipping those results to pixels).
 *
 * Drives the REAL SearchModal composition through `useSearchStore` with
 * deterministic synthetic result sets, measuring two things per interaction:
 *   - `commit` — React render + commit only (flushSync), no effects.
 *     The modal's own main-thread cost, comparable to the editor's dispatch.
 *   - `paint` — from state update until the next painted frame after passive
 *     effects drain. This captures the PreviewView CM6 re-parse + decoration
 *     work that `commit` cannot see (it runs in useEffect, post-commit).
 *
 * p95 of `paint` is the number to watch against the 16.67ms frame budget.
 *
 * Safety: bypasses `runSearch` entirely (no invoke, no Rust side effects) and
 * restores the store to a clean closed state when done. Runs on the live
 * modal — the dialog briefly shows synthetic results during a run, same as
 * the editor benchmark briefly swaps in a synthetic document.
 */
import { useSearchStore } from "../../store";
import { buildResults, DEFAULT_TIERS } from "./fixtures";
import { QUERY, TYPE_PREFIXES } from "./scenarios";
import {
  collectStats,
  settle,
  step,
  type SearchBenchmarkOptions,
  type SearchBenchmarkSample,
} from "./timing";

/**
 * Run the search-modal benchmark against the live app. Opens the modal,
 * injects synthetic results at each tier, and measures each interaction
 * phase. Restores a clean closed state when done.
 */
export async function runSearchBenchmark(
  opts: SearchBenchmarkOptions = {},
): Promise<SearchBenchmarkSample[]> {
  const tiers = opts.tiers ?? DEFAULT_TIERS;
  const reps = opts.reps ?? 20;
  const warmup = opts.warmup ?? 6;

  const samples: SearchBenchmarkSample[] = [];

  const run = async (
    phase: string,
    tierName: string,
    makeStep: (i: number) => () => void,
  ): Promise<void> => {
    for (let i = 0; i < warmup; i++) {
      await step(makeStep(i));
    }
    const commits: number[] = [];
    const paints: number[] = [];
    for (let i = 0; i < reps; i++) {
      const r = await step(makeStep(i));
      commits.push(r.commit);
      paints.push(r.paint);
    }
    samples.push({
      tier: tierName,
      phase,
      samples: reps,
      ...collectStats(commits, paints),
    });
  };

  try {
    for (const tier of tiers) {
      const files = buildResults(tier);
      const totalHits = files.length * tier.matchesPerFile;
      const m = tier.matchesPerFile;

      // open-cold: dialog fully remounts per rep (close + reopen), then the
      // first result set is installed in the same commit as the open.
      const openCommits: number[] = [];
      const openPaints: number[] = [];
      const collectOpen = async () => {
        useSearchStore.getState().closeSearch();
        await settle();
        const r = await step(() => {
          useSearchStore.setState({
            isSearchOpen: true,
            searchQuery: QUERY,
            searchResults: files,
            searchTotalHits: totalHits,
            searchSelectedIndex: 0,
            isSearchLoading: false,
          });
        });
        openCommits.push(r.commit);
        openPaints.push(r.paint);
        await settle();
      };
      for (let i = 0; i < warmup; i++) await collectOpen();
      for (let i = 0; i < reps; i++) await collectOpen();
      samples.push({
        tier: tier.name,
        phase: "open-cold",
        samples: reps,
        ...collectStats(openCommits, openPaints),
      });

      // Remaining phases: modal is now open with data in place.
      await run(
        "install",
        tier.name,
        (i) => () =>
          useSearchStore.setState({
            searchResults: i % 2 === 0 ? files : files.map((f) => ({ ...f })),
          }),
      );

      await run("nav-same-file", tier.name, (i) => () => {
        const gi = i % 2 === 0 ? 3 : m - 5;
        useSearchStore.setState({ searchSelectedIndex: gi });
      });

      await run("nav-cross-file", tier.name, (i) => () => {
        const gi = i % 2 === 0 ? m - 1 : m;
        useSearchStore.setState({ searchSelectedIndex: gi });
      });

      // Real typing path: setSearchQuery also resets searchSelectedIndex to 0,
      // which re-selects the first result and reloads its preview. The
      // earlier direct setState skipped that reset, under-measuring every
      // keystroke against the real input handler.
      await run("keystroke", tier.name, (i) => () => {
        useSearchStore.getState().setSearchQuery(
          TYPE_PREFIXES[i % TYPE_PREFIXES.length],
        );
      });
    }
  } finally {
    useSearchStore.setState({
      isSearchOpen: false,
      searchQuery: "",
      searchResults: [],
      searchTotalHits: 0,
      searchSelectedIndex: 0,
      isSearchLoading: false,
    });
  }

  return samples;
}
