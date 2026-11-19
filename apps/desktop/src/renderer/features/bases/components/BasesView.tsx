import { useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { invoke } from "@workspace/platform";
import { Button } from "@workspace/ui/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@workspace/ui/components/ui/context-menu";
import { useEventListener } from "@workspace/utils";
import type { ViewProps } from "@workspace/views";
import { formatCell } from "../lib/formatCell";
import { exportCsv, isEditableColumn, isNotePath, searchMatches } from "../lib/table";
import { upsertFrontmatterProperty } from "../lib/frontmatter";
import { useBaseTable } from "../hooks/useBaseTable";
import { useBaseConfigActions } from "../hooks/useBaseConfigActions";
import type { BaseCellValue, BaseGroup, BaseRow, BaseResult } from "../types";
import { CellEditor } from "./CellEditor";
import { Toolbar } from "./Toolbar";
import { TableBody } from "./TableBody";
import { CardsBody } from "./CardsBody";
import { ListBody } from "./ListBody";
import { KanbanBody } from "./KanbanBody";

const ROW_HEIGHT = 28;

type GroupedItem =
  | { kind: "header"; group: BaseGroup; key: string }
  | { kind: "row"; row: BaseRow; key: string };

export function BasesView({ tab }: ViewProps) {
  const { result, error, loading, view, setView, page, setPage, refresh } = useBaseTable(tab);
  const { patch, newItem } = useBaseConfigActions(tab.path, view, refresh);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [selection, setSelection] = useState<number | null>(null);
  const [editing, setEditing] = useState<{
    row: BaseRow;
    column: BaseResult["columns"][number];
    value: string;
  } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const columns = useMemo(() => result?.columns ?? [], [result]);
  const gridTemplateColumns = columns
    .map((column) => `minmax(${column.kind === "text" ? 180 : 120}px, 1fr)`)
    .join(" ");

  const tokens = useMemo(
    () => search.trim().toLowerCase().split(/\s+/).filter(Boolean),
    [search],
  );
  const visibleRows = useMemo(
    () => (result ? result.rows.filter((row) => searchMatches(row, tokens, columns)) : []),
    [result, tokens, columns],
  );

  const startEdit = (row: BaseRow, column: BaseResult["columns"][number]) => {
    setEditing({ row, column, value: formatCell(row.cells[column.id]) });
  };

  const onRowClick = (row: BaseRow) => {
    const column = columns.find((entry) => isEditableColumn(entry));
    if (column && isNotePath(row.path)) {
      startEdit(row, column);
      return;
    }
    void invoke("open_note", { path: row.path });
  };

  const commitEdit = async (text: string) => {
    if (!editing) return;
    const { row, column } = editing;
    const current = row.cells[column.id];
    let cell: BaseCellValue;
    if (current?.type === "checkbox") {
      cell = { type: "checkbox", value: text === "true" || text === "1" };
    } else if (current?.type === "number" || column.kind === "number") {
      const parsed = Number.parseFloat(text);
      cell = Number.isFinite(parsed) ? { type: "number", value: parsed } : { type: "null" };
    } else {
      cell = { type: "text", value: text };
    }
    try {
      const content = await invoke<string>("open_note", { path: row.path });
      await invoke("save_note", {
        path: row.path,
        content: upsertFrontmatterProperty(content, column.id, cell),
      });
      setEditing(null);
      await refresh();
    } catch {
      setEditing(null);
    }
  };

  const viewType = result?.viewType ?? "table";
  const viewData = result?.viewData ?? {};
  const imageProperty = typeof viewData.image === "string" ? viewData.image : undefined;

  // Table renders a flat row list; flatten groups into headers + rows.
  const groupedItems = useMemo<GroupedItem[]>(() => {
    if (viewType !== "table") return [];
    const groups = result?.groups ?? [];
    if (visibleRows.length === 0 || groups.length === 0) {
      return visibleRows.map((row, index) => ({ kind: "row" as const, row, key: `row-${index}` }));
    }
    const byId = new Map(groups.map((group) => [group.id, group]));
    const flat: GroupedItem[] = [];
    let lastGroup: string | null | undefined;
    let seenGroup = false;
    visibleRows.forEach((row, index) => {
      if (!seenGroup || row.group !== lastGroup) {
        // Never silently drop a header when the engine omitted the group entry.
        const id = row.group ?? "";
        const fallback: BaseResult["groups"][number] = {
          id,
          label: id || "(Empty)",
          count: visibleRows.filter((row) => row.group === id).length,
          key: { type: "null" } as BaseResult["groups"][number]["key"],
        };
        flat.push({ kind: "header" as const, group: byId.get(id) ?? fallback, key: `group-${id}` });
        lastGroup = row.group;
        seenGroup = true;
      }
      flat.push({ kind: "row" as const, row, key: `row-${index}` });
    });
    return flat;
  }, [viewType, visibleRows, result]);

  const virtualizer = useVirtualizer({
    count: groupedItems.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
  });

  useEventListener<KeyboardEvent>(scrollRef.current, "keydown", (event) => {
    const target = event.target as HTMLElement | null;
    if (
      target?.isContentEditable ||
      target?.matches("input, textarea, select")
    ) {
      return;
    }
    const rowIndexes = groupedItems
      .map((item, index) => (item.kind === "row" ? index : -1))
      .filter((index) => index >= 0);
    if (rowIndexes.length === 0) return;
    const current = selection === null ? -1 : rowIndexes.indexOf(selection);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      const next = Math.min(Math.max(current + step, 0), rowIndexes.length - 1);
      const index = rowIndexes[next];
      setSelection(index);
      virtualizer.scrollToIndex(index, { align: "auto" });
    } else if (event.key === "Enter") {
      event.preventDefault();
      const item = groupedItems[selection ?? rowIndexes[0]];
      if (item?.kind === "row") onRowClick(item.row);
    } else if (event.key === "Escape") {
      setSelection(null);
    }
  });

  const body =
    viewType === "cards" ? (
      <CardsBody
        rows={visibleRows}
        columns={columns}
        cardSize={typeof viewData.cardSize === "number" ? viewData.cardSize : undefined}
        imageProperty={imageProperty}
        imageAspectRatio={typeof viewData.imageAspectRatio === "number" ? viewData.imageAspectRatio : 1}
      />
    ) : viewType === "list" ? (
      <ListBody rows={visibleRows} columns={columns} />
    ) : viewType === "kanban" ? (
      <KanbanBody result={result} visibleRows={visibleRows} columns={columns} />
    ) : (
      <TableBody
        items={groupedItems}
        virtualizer={virtualizer}
        columns={columns}
        gridTemplateColumns={gridTemplateColumns}
        onRowClick={onRowClick}
        selectedIndex={selection}
      />
    );

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--sat-surface-2)]">
      <Toolbar
        result={result}
        search={search}
        onSearch={setSearch}
        onView={setView}
        onNotice={setNotice}
        patch={patch}
        newItem={newItem}
      />

      {notice && (
        <div className="shrink-0 border-b border-[var(--sat-state-warning)]/30 px-3 py-1 sat-type-compact text-[var(--sat-state-warning)]">
          {notice}
        </div>
      )}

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
        viewType === "table" ? (
          <ContextMenu>
            <ContextMenuTrigger className="min-h-0 flex-1">
              <div
                ref={scrollRef}
                tabIndex={0}
                role="grid"
                aria-label="Base results"
                className="h-full overflow-auto focus:outline-none"
              >
                {body}
              </div>
            </ContextMenuTrigger>
            <ContextMenuContent className="w-44 sat-type-compact">
              <ContextMenuItem
                disabled={selection === null}
                onClick={() => {
                  const item = groupedItems[selection ?? -1];
                  if (item?.kind === "row") onRowClick(item.row);
                }}
              >
                Open selected note
              </ContextMenuItem>
              <ContextMenuItem onClick={() => void refresh()}>Refresh results</ContextMenuItem>
            </ContextMenuContent>
          </ContextMenu>
        ) : (
          <div className="min-h-0 flex-1">{body}</div>
        )
      )}

      <div className="flex h-7 shrink-0 items-center gap-3 border-t border-[var(--sat-layout-border)] px-3 sat-type-micro text-[var(--sat-text-faint)]">
        <span className="tabular-nums">{result?.baseBacklinks ?? 0} backlinks</span>
        <span className="tabular-nums">{result?.allProperties.length ?? 0} properties</span>
        <span className="ml-auto tabular-nums">
          {result?.truncated
            ? `Showing ${result.shown} of ${result.total}`
            : `Showing ${result?.shown ?? 0} rows`}
        </span>
        <Button type="button" variant="ghost" size="xs" disabled={loading || page === 0} onClick={() => setPage(page - 1)} aria-label="Previous page">
          ‹
        </Button>
        <Button type="button" variant="ghost" size="xs" disabled={loading || !result?.hasMore} onClick={() => setPage(page + 1)} aria-label="Next page">
          ›
        </Button>
        <Button type="button" variant="ghost" size="xs" onClick={() => void refresh()}>Refresh</Button>
        <Button type="button" variant="ghost" size="xs" disabled={!result} onClick={() => result && exportCsv(result)}>
          CSV
        </Button>
      </div>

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

      {editing && (
        <CellEditor
          value={editing.value}
          label={editing.column.name}
          onCommit={commitEdit}
          onCancel={() => setEditing(null)}
        />
      )}
    </div>
  );
}
