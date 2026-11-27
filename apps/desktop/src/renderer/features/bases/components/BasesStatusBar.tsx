import { Button } from "@workspace/ui/components/ui/button";
import { exportCsv } from "../lib/table";
import type { BaseResult } from "../types";

/** Obsidian-shaped status bar: file facts on the left, results actions on the right. */
export function BasesStatusBar({
  result,
  loading,
  page,
  onPage,
  onRefresh,
}: {
  result: BaseResult | null;
  loading: boolean;
  page: number;
  onPage: (page: number) => void;
  onRefresh: () => void;
}) {
  return (
    <div className="flex h-7 shrink-0 items-center gap-3 border-t border-[var(--sat-layout-border)] px-3 sat-type-micro text-[var(--sat-text-faint)]">
      <span className="tabular-nums">{result?.base_backlinks ?? 0} backlinks</span>
      <span className="tabular-nums">{result?.all_properties.length ?? 0} properties</span>
      <span className="ml-auto tabular-nums">
        {result?.truncated
          ? `Showing ${result.shown} of ${result.total}`
          : `Showing ${result?.shown ?? 0} rows`}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="xs"
        disabled={loading || page === 0}
        onClick={() => onPage(page - 1)}
        aria-label="Previous page"
      >
        ‹
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="xs"
        disabled={loading || !result?.has_more}
        onClick={() => onPage(page + 1)}
        aria-label="Next page"
      >
        ›
      </Button>
      <Button type="button" variant="ghost" size="xs" onClick={onRefresh}>
        Refresh
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="xs"
        disabled={!result}
        onClick={() => result && exportCsv(result)}
      >
        CSV
      </Button>
    </div>
  );
}
