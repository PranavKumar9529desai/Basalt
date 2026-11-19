import { useMemo, useRef, useState, type RefObject } from "react";
import { useVirtualizer, type Virtualizer } from "@tanstack/react-virtual";
import { invoke } from "@workspace/platform";
import {
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconTable,
} from "@tabler/icons-react";
import { Button } from "@workspace/ui/components/ui/button";
import { CellEditor } from "./CellEditor";
import type { ViewProps } from "@workspace/views";
import { formatCell } from "../lib/formatCell";
import { upsertFrontmatterProperty } from "../lib/frontmatter";
import { useBaseTable } from "../hooks/useBaseTable";
import type { BaseCellValue, BaseGroup, BaseRow, BaseResult } from "../types";

function exportCsv(result: BaseResult): void {
  const quote = (text: string) => (text.includes(",") ? `"${text.replace(/"/g, '""')}"` : text);
  const header = result.columns.map((column) => quote(column.name)).join(",");
  const body = result.rows
    .map((row) => result.columns.map((column) => quote(formatCell(row.cells[column.id]))).join(","))
    .join("\n");
  const blob = new Blob([`${header}\n${body}\n`], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${result.view}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function isEditableColumn(column: BaseResult["columns"][number]): boolean {
  return column.id !== "file.name" && !column.id.startsWith("formula.");
}

/** Properties only exist on notes — editing an asset would inject a YAML block into a file type that has none. */
function isNotePath(path: string): boolean {
  return /\.md$/i.test(path) && !/\.base$/i.test(path);
}

const ROW_HEIGHT = 28;
const CARD_MAX_WIDTH = 800;

type DisplayItem =
  | { kind: "header"; group: BaseGroup; key: string }
  | { kind: "row"; row: BaseRow; key: string };

/** Token-AND search over a row's property values, like Obsidian's search. */
function searchMatches(row: BaseRow, tokens: string[], columns: BaseResult["columns"]): boolean {
  if (tokens.length === 0) return true;
  const haystack = columns
    .map((column) => formatCell(row.cells[column.id]))
    .join(" ")
    .toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

function cardImageSrc(row: BaseRow, imageProperty: string | undefined): string | undefined {
  const cell = imageProperty ? row.cells[imageProperty] : undefined;
  if (!cell || cell.type !== "link" || !cell.path) return undefined;
  return `asset://localhost/${cell.path}`;
}

function CellRows({ row, columns }: { row: BaseRow; columns: BaseResult["columns"] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-0.5">
      {columns.map((column) => (
        <span className="inline-flex items-baseline gap-1" key={column.id}>
          <span className="sat-type-micro text-[var(--sat-text-muted)]">{column.name}:</span>
          <span className="truncate sat-type-compact text-[var(--sat-text-primary)]">
            {formatCell(row.cells[column.id])}
          </span>
        </span>
      ))}
    </div>
  );
}

export function BasesView({ tab }: ViewProps) {
  const { result, error, loading, view, setView, page, setPage, refresh } = useBaseTable(tab);
  const [search, setSearch] = useState("");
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

  const tableItems = useMemo<DisplayItem[]>(() => {
    const groups = result?.groups ?? [];
    if (visibleRows.length === 0 || groups.length === 0) {
      return visibleRows.map((row, index) => ({ kind: "row", row, key: `row-${index}` }));
    }
    const byId = new Map(groups.map((group) => [group.id, group]));
    const flat: DisplayItem[] = [];
    let lastGroup: string | null | undefined;
    let seenGroup = false;
    visibleRows.forEach((row, index) => {
      if (!seenGroup || row.group !== lastGroup) {
        const group = byId.get(row.group ?? "");
        if (group) flat.push({ kind: "header", group, key: `group-${group.id}` });
        lastGroup = row.group;
        seenGroup = true;
      }
      flat.push({ kind: "row", row, key: `row-${index}` });
    });
    return flat;
  }, [visibleRows, result]);

  const virtualizer = useVirtualizer({
    count: tableItems.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
  });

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

  const startEdit = (row: BaseRow, column: BaseResult["columns"][number]) => {
    setEditing({
      row,
      column,
      value: formatCell(row.cells[column.id]),
    });
  };

  const onRowClick = (row: BaseRow) => {
    const column = columns.find((entry) => isEditableColumn(entry));
    if (column && isNotePath(row.path)) {
      startEdit(row, column);
      return;
    }
    void invoke("open_note", { path: row.path });
  };

  const viewType = result?.viewType ?? "table";
  const viewData = result?.viewData ?? {};
  const imageProperty = typeof viewData.image === "string" ? viewData.image : undefined;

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
        items={tableItems}
        virtualizer={virtualizer}
        scrollRef={scrollRef}
        columns={columns}
        gridTemplateColumns={gridTemplateColumns}
        onRowClick={onRowClick}
      />
    );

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
              const views = result?.views ?? [];
              if (views.length === 0) return;
              const current = views.indexOf(view ?? views[0]);
              setView(views[(current + 1) % views.length]);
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
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search this view…"
          className="h-6 min-w-32 rounded-sm border border-[var(--sat-layout-border)] bg-[var(--sat-surface-3)] px-2 sat-type-compact text-[var(--sat-text-primary)] placeholder:text-[var(--sat-text-faint)] focus:outline-none"
        />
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
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={!result}
            onClick={() => {
              if (result) exportCsv(result);
            }}
          >
            Export CSV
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
        <div className="min-h-0 flex-1 overflow-auto">{body}</div>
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

function TableBody({
  items,
  virtualizer,
  scrollRef,
  columns,
  gridTemplateColumns,
  onRowClick,
}: {
  items: DisplayItem[];
  virtualizer: Pick<
    Virtualizer<HTMLDivElement, Element>,
    "getVirtualItems" | "getTotalSize"
  >;
  scrollRef: RefObject<HTMLDivElement | null>;
  columns: BaseResult["columns"];
  gridTemplateColumns: string;
  onRowClick: (row: BaseRow) => void;
}) {
  if (columns.length === 0) {
    return <div className="p-4 sat-type-compact text-[var(--sat-text-muted)]">No columns to display.</div>;
  }
  return (
    <div ref={scrollRef} className="h-full">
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
                <span className="tabular-nums text-[var(--sat-text-faint)]">{item.group.count}</span>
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
              onClick={() => onRowClick(item.row)}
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
    </div>
  );
}

function CardsBody({
  rows,
  columns,
  cardSize,
  imageProperty,
  imageAspectRatio,
}: {
  rows: BaseRow[];
  columns: BaseResult["columns"];
  cardSize?: number;
  imageProperty?: string;
  imageAspectRatio: number;
}) {
  const width = Math.min(Math.max(cardSize ?? 260, 100), CARD_MAX_WIDTH);
  if (rows.length === 0) {
    return <div className="p-4 sat-type-compact text-[var(--sat-text-muted)]">No results.</div>;
  }
  return (
    <div
      className="grid auto-rows-max gap-3 p-3"
      style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${width}px, 1fr))` }}
    >
      {rows.map((row) => {
        const image = cardImageSrc(row, imageProperty);
        return (
          <Button
            key={row.path}
            type="button"
            variant="ghost"
            className="flex h-full flex-col justify-stretch gap-1.5 rounded-lg border border-[var(--sat-layout-border)] p-0"
            onClick={() => void invoke("open_note", { path: row.path })}
          >
            {image && imageAspectRatio > 0 ? (
              <div
                className="h-36 w-full shrink-0 overflow-hidden rounded-t-lg"
                style={{ aspectRatio: String(imageAspectRatio) }}
              >
                <img src={image} alt="" className="h-full w-full object-cover" />
              </div>
            ) : null}
            <CellRows row={row} columns={columns} />
          </Button>
        );
      })}
    </div>
  );
}

function ListBody({ rows, columns }: { rows: BaseRow[]; columns: BaseResult["columns"] }) {
  if (rows.length === 0) {
    return <div className="p-4 sat-type-compact text-[var(--sat-text-muted)]">No results.</div>;
  }
  return (
    <ul className="divide-y divide-[var(--sat-layout-border)]/60">
      {rows.map((row) => (
        <li key={row.path} className="py-1">
          <Button
            type="button"
            variant="ghost"
            className="w-full justify-start p-0"
            onClick={() => void invoke("open_note", { path: row.path })}
          >
            <span className="sat-type-label text-[var(--sat-text-primary)]">
              {formatCell(row.cells[columns[0]?.id ?? ""])}
            </span>
            <span className="flex-1 truncate text-[var(--sat-text-muted)] sat-type-compact">
              {columns
                .slice(1)
                .map((column) => formatCell(row.cells[column.id]))
                .filter(Boolean)
                .join(" · ")}
            </span>
          </Button>
        </li>
      ))}
    </ul>
  );
}

function KanbanBody({
  result,
  visibleRows,
  columns,
}: {
  result: BaseResult | null;
  visibleRows: BaseRow[];
  columns: BaseResult["columns"];
}) {
  const byId = useMemo(() => new Map(result?.groups.map((group) => [group.id, group]) ?? []), [result]);
  const buckets = useMemo(() => {
    const out = new Map<string, BaseRow[]>();
    for (const row of visibleRows) {
      const id = row.group ?? "";
      const bucket = out.get(id) ?? [];
      bucket.push(row);
      out.set(id, bucket);
    }
    return out;
  }, [visibleRows]);
  const columnNames = useMemo(() => {
    // Kanban needs a groupBy; fall back to a single unnamed column.
    const ids = [...buckets.keys()];
    return ids.map((id) => ({ id, label: byId.get(id)?.label || "(Empty)" }));
  }, [buckets, byId]);

  return (
    <div className="flex h-full w-full flex-col gap-3 p-3">
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        {columnNames.map((column) => (
          <span key={column.id} className="sat-type-label text-[var(--sat-text-primary)]">
            {column.label} ({buckets.get(column.id)?.length ?? 0})
          </span>
        ))}
      </div>
      <div className="flex flex-1 gap-3 overflow-x-auto">
        {columnNames.map((column) => {
          const rows = buckets.get(column.id) ?? [];
          return (
            <div key={column.id} className="flex w-[300px] shrink-0 flex-col gap-2 rounded-lg bg-[var(--sat-surface-3)] p-2">
              {rows.map((row) => (
                <Button
                  key={row.path}
                  type="button"
                  variant="ghost"
                  className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left"
                  onClick={() => void invoke("open_note", { path: row.path })}
                >
                  <span className="truncate sat-type-compact text-[var(--sat-text-primary)]">
                    {formatCell(row.cells[columns[0]?.id ?? ""])}
                  </span>
                </Button>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
