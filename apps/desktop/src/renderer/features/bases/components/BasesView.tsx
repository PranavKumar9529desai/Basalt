import { useMemo, useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { invoke } from "@workspace/platform";
import {
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconTable,
} from "@tabler/icons-react";
import { Button } from "@workspace/ui/components/ui/button";
import type { ViewProps } from "@workspace/views";
import { formatCell } from "../lib/formatCell";
import { useBaseTable } from "../hooks/useBaseTable";
import type { BaseGroup, BaseRow } from "../types";

const ROW_HEIGHT = 28;

type DisplayItem =
  | { kind: "header"; group: BaseGroup; key: string }
  | { kind: "row"; row: BaseRow; key: string };

export function BasesView({ tab }: ViewProps) {
  const { result, error, loading, view, setView, page, setPage, refresh } = useBaseTable(tab);
  const scrollRef = useRef<HTMLDivElement>(null);
  const items = useMemo<DisplayItem[]>(() => {
    if (!result) return [];
    if (result.groups.length === 0) {
      return result.rows.map((row, index) => ({ kind: "row", row, key: `row-${index}` }));
    }
    const byId = new Map(result.groups.map((group) => [group.id, group]));
    const flat: DisplayItem[] = [];
    let lastGroup: string | null | undefined;
    let seenGroup = false;
    result.rows.forEach((row, index) => {
      if (!seenGroup || row.group !== lastGroup) {
        const group = byId.get(row.group ?? "");
        if (group) flat.push({ kind: "header", group, key: `group-${group.id}` });
        lastGroup = row.group;
        seenGroup = true;
      }
      flat.push({ kind: "row", row, key: `row-${index}` });
    });
    return flat;
  }, [result]);
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
  });

  const columns = result?.columns ?? [];
  const gridTemplateColumns = columns
    .map((column) => `minmax(${column.kind === "text" ? 180 : 120}px, 1fr)`)
    .join(" ");

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--sat-surface-2)]">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-[var(--sat-layout-border)] px-3">
        <IconTable size={15} className="text-[var(--sat-text-muted)]" />
        <span className="sat-type-label font-medium text-[var(--sat-text-primary)]">
          {result?.view ?? tab.title}
        </span>
        {result && result.views.length > 1 && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-label="Switch view"
            onClick={() => {
              const current = result.views.indexOf(view ?? result.views[0]);
              setView(result.views[(current + 1) % result.views.length]);
            }}
          >
            <IconChevronDown size={13} />
          </Button>
        )}
        {result && (
          <span className="sat-type-micro tabular-nums text-[var(--sat-text-faint)]">
            {result.shown}/{result.total}
            {result.truncated ? " (limited)" : ""}
          </span>
        )}
        <div className="ml-auto flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={loading || page === 0}
            onClick={() => setPage(page - 1)}
            aria-label="Previous page"
          >
            <IconChevronLeft size={14} />
          </Button>
          <span className="sat-type-micro tabular-nums text-[var(--sat-text-muted)]">
            {page + 1}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={loading || !result?.hasMore}
            onClick={() => setPage(page + 1)}
            aria-label="Next page"
          >
            <IconChevronRight size={14} />
          </Button>
          <Button type="button" variant="ghost" size="xs" onClick={() => void refresh()}>
            Refresh
          </Button>
        </div>
      </div>

      {error && (
        <div className="shrink-0 border-b border-[var(--sat-state-danger)]/30 px-3 py-2 sat-type-compact text-[var(--sat-state-danger)]">
          {error}
        </div>
      )}
      {result && result.errors.length > 0 && (
        <div className="shrink-0 border-b border-[var(--sat-state-warning)]/30 px-3 py-2 sat-type-compact text-[var(--sat-state-warning)]">
          {result.errors.length} row{result.errors.length === 1 ? "" : "s"} could not be read.
        </div>
      )}
      {loading && !result ? (
        <div className="p-4 sat-type-compact text-[var(--sat-text-muted)]">Loading base…</div>
      ) : (
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto">
          <div
            className="sticky top-0 z-10 grid border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-3)] sat-type-label text-[var(--sat-text-muted)]"
            style={{ gridTemplateColumns }}
          >
            {columns.map((column) => (
              <div key={column.id} className="truncate px-3 py-1.5">
                {column.name}
              </div>
            ))}
          </div>
          {columns.length === 0 ? (
            <div className="p-4 sat-type-compact text-[var(--sat-text-muted)]">
              No columns to display.
            </div>
          ) : (
            <div className="relative" style={{ height: virtualizer.getTotalSize() }}>
              {virtualizer.getVirtualItems().map((virtualRow) => {
                const item = items[virtualRow.index];
                if (!item) return null;
                const style = {
                  height: virtualRow.size,
                  transform: `translateY(${virtualRow.start}px)`,
                };
                if (item.kind === "header") {
                  return (
                    <div
                      key={item.key}
                      data-base-group={item.group.id}
                      className="absolute left-0 top-0 flex w-full items-center gap-2 border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-3)] px-3 sat-type-label text-[var(--sat-text-primary)]"
                      style={style}
                    >
                      <span className="truncate">{item.group.label || "(Empty)"}</span>
                      <span className="tabular-nums text-[var(--sat-text-faint)]">
                        {item.group.count}
                      </span>
                    </div>
                  );
                }
                return (
                  <Button
                    key={item.key}
                    type="button"
                    variant="ghost"
                    className="absolute left-0 top-0 grid h-auto w-full justify-start rounded-none border-b border-[var(--sat-layout-border)]/50 p-0 sat-type-compact text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]"
                    style={{ ...style, gridTemplateColumns }}
                    onClick={() => void invoke("open_note", { path: item.row.path })}
                  >
                    {columns.map((column) => (
                      <div key={column.id} className="truncate px-3 py-1">
                        {formatCell(item.row.cells[column.id])}
                      </div>
                    ))}
                  </Button>
                );
              })}
            </div>
          )}
          {result && Object.keys(result.summaries).length > 0 && (
            <div
              className="sticky bottom-0 grid border-t border-[var(--sat-layout-border)] bg-[var(--sat-surface-3)] sat-type-compact text-[var(--sat-text-primary)]"
              style={{ gridTemplateColumns }}
            >
              {columns.map((column) => (
                <div key={column.id} className="truncate px-3 py-1 tabular-nums">
                  {formatCell(result.summaries[column.id])}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
