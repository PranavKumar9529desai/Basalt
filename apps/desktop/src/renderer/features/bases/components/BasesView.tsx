import { useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@workspace/ui/components/ui/context-menu";
import { basename, isFolderUri, useEventListener } from "@workspace/utils";
import type { ViewProps } from "@workspace/views";
import { formatCell } from "../lib/formatCell";
import { orderItemsByPaths } from "../lib/gridDrag";
import { isEditableColumn, isEditableNotePath } from "../lib/table";
import { upsertFrontmatterProperty } from "../lib/frontmatter";
import { useBaseTable } from "../hooks/useBaseTable";
import { useBaseConfigActions } from "../hooks/useBaseConfigActions";
import { useFolderBaseActions } from "../hooks/useFolderBaseActions";
import { useFolderEntrySelection } from "../hooks/useFolderEntrySelection";
import { useBaseTableKeyboard } from "../hooks/useBaseTableKeyboard";
import { captureBasesClick, useNoteActions } from "../hooks/useNoteActions";
import type { BaseCellValue, BaseRow, BaseResult } from "../types";
import { CellEditor } from "./CellEditor";
import { BasesToolbar } from "./BasesToolbar";
import { BasesStatusBar } from "./BasesStatusBar";
import { TableBody } from "./TableBody";
import { CardsBody } from "./CardsBody";
import { ListBody } from "./ListBody";
import { FolderSelectionBar } from "./FolderSelectionBar";
import { groupedBaseRows } from "../lib/groupedItems";
import { tabHistoryFlags } from "../lib/tabHistoryFlags";
import { type BaseSort, sortBaseRows } from "./ListBody.helpers";
import { KanbanBody } from "./KanbanBody";

const ROW_HEIGHT = 28;

export function BasesView({ tab }: ViewProps) {
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 150);
    return () => clearTimeout(timer);
  }, [search]);
  const { result, error, loading, view, setView, page, setPage, refresh } = useBaseTable(tab, debouncedSearch);
  const { patch, newItem } = useBaseConfigActions(result?.backing_base_path ?? tab.path, view, refresh);
  const {
    createNoteInFolder,
    createSubfolder,
    deleteEntry,
    duplicateEntry,
    moveToFolder,
    patchFolderBase,
    resetFolderBase,
    saveFolderAsBase,
    navigateFolder,
  } = useFolderBaseActions(tab.id, tab.path, refresh);
  const visibleRows = useMemo(() => result?.rows ?? [], [result]);
  const folderPaths = useMemo(
    () => new Set(visibleRows.filter((row) => row.is_folder).map((row) => row.path)),
    [visibleRows],
  );
  const noteScope = useMemo(
    () => ({ tabId: tab.id, folderPaths }),
    [tab.id, folderPaths],
  );
  const { openNote, readNote, saveNote } = useNoteActions(noteScope);
  const [notice, setNotice] = useState<string | null>(null);
  const [selection, setSelection] = useState<number | null>(null);
  const [layoutOverride, setLayoutOverride] = useState<"cards" | "list" | null>(null);
  const [virtualSort, setVirtualSort] = useState<BaseSort[] | null>(null);
  const [manualOrder, setManualOrder] = useState<string[] | null>(null);
  const [foldersFirstOverride, setFoldersFirstOverride] = useState<boolean | null>(null);
  const [editing, setEditing] = useState<{
    row: BaseRow;
    column: BaseResult["columns"][number];
    value: string;
  } | null>(null);
  const isVirtualFolder = isFolderUri(tab.path) && !result?.backing_base_path;
  const foldersFirst = foldersFirstOverride ?? result?.folders_first ?? true;
  const resultSort = result?.view_state.sort;
  const activeSort = useMemo(
    () => (isVirtualFolder && virtualSort ? virtualSort : (resultSort ?? [])),
    [isVirtualFolder, virtualSort, resultSort],
  );
  const isManualSort = activeSort[0]?.property === "manual";
  const displayRows = useMemo(() => {
    if (isManualSort) {
      return manualOrder ? orderItemsByPaths(visibleRows, manualOrder) : visibleRows;
    }
    if (!isVirtualFolder || (virtualSort === null && foldersFirstOverride === null)) {
      return visibleRows;
    }
    return sortBaseRows(visibleRows, activeSort, foldersFirst);
  }, [
    isManualSort,
    manualOrder,
    isVirtualFolder,
    virtualSort,
    foldersFirstOverride,
    activeSort,
    foldersFirst,
    visibleRows,
  ]);
  const entrySelection = useFolderEntrySelection({
    rows: visibleRows,
    orderedRows: displayRows,
    tab,
    deleteEntry,
    refresh,
    openPath: openNote,
    onError: setNotice,
  });
  const { selectedPaths } = entrySelection;
  const navKey = `${tab.id}:${tab.path}:${tab.docEpoch ?? 0}`;
  const [prevNavKey, setPrevNavKey] = useState(navKey);
  if (prevNavKey !== navKey) {
    setPrevNavKey(navKey);
    setNotice(null);
    setSelection(null);
    entrySelection.clear();
    setEditing(null);
    setLayoutOverride(null);
    setVirtualSort(null);
    setManualOrder(null);
    setFoldersFirstOverride(null);
  }
  const scrollRef = useRef<HTMLDivElement>(null);
  const selectionRootRef = useRef<HTMLElement>(null);

  const columns = useMemo(() => result?.columns ?? [], [result]);
  const gridTemplateColumns = columns
    .map((column) => `minmax(${column.kind === "text" ? 180 : 120}px, 1fr)`)
    .join(" ");

  const startEdit = (row: BaseRow, column: BaseResult["columns"][number]) => {
    setEditing({ row, column, value: formatCell(row.cells[column.id]) });
  };

  const onCellClick = (
    row: BaseRow,
    column: BaseResult["columns"][number],
    event?: ReactMouseEvent,
  ) => {
    if (!row.is_folder && isEditableColumn(column) && isEditableNotePath(row.path)) {
      startEdit(row, column);
    } else {
      openNote(row.path, event);
    }
  };

  const onRowClick = (row: BaseRow, event?: ReactMouseEvent) => openNote(row.path, event);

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
      const content = await readNote(row.path);
      await saveNote(row.path, upsertFrontmatterProperty(content, column.id, cell));
      setEditing(null);
      await refresh();
    } catch {
      setEditing(null);
    }
  };

  const historyFlags = tabHistoryFlags(tab);
  const viewType = layoutOverride ?? result?.view_type ?? "table";

  const handleLayoutChange = (nextType: "cards" | "list") => {
    setLayoutOverride(nextType);
    if (isVirtualFolder) {
      void patchFolderBase({ view_type: nextType }).catch((err: unknown) =>
        setNotice(String(err)),
      );
    }
  };

  const handleSortChange = (nextSort: BaseSort[]) => {
    const switchingToManual = nextSort[0]?.property === "manual" && !isManualSort;
    let nextManualPaths = manualOrder;
    if (switchingToManual && !nextManualPaths) {
      if (result?.manual_order?.length) {
        const byName = new Map(visibleRows.map((row) => [basename(row.path), row.path]));
        nextManualPaths = result.manual_order
          .map((name) => byName.get(name))
          .filter((p): p is string => Boolean(p));
        for (const row of visibleRows) {
          if (!nextManualPaths.includes(row.path)) {
            nextManualPaths.push(row.path);
          }
        }
      } else {
        nextManualPaths = displayRows.map((row) => row.path);
      }
      setManualOrder(nextManualPaths);
    }
    if (isVirtualFolder) {
      setVirtualSort(nextSort);
      const patchPayload = switchingToManual
        ? {
            sort: nextSort,
            manual_order: (nextManualPaths ?? []).map(basename),
          }
        : { sort: nextSort };
      void patchFolderBase(patchPayload).catch((err: unknown) =>
        setNotice(String(err)),
      );
      return;
    }
    void patch({ sort: nextSort.length ? nextSort : null }).catch((err: unknown) =>
      setNotice(String(err)),
    );
  };

  const handleToggleFoldersFirst = () => {
    const next = !foldersFirst;
    setFoldersFirstOverride(next);
    if (isVirtualFolder) {
      void patchFolderBase({ folders_first: next }).catch((err: unknown) =>
        setNotice(String(err)),
      );
    }
  };

  const handleManualReorder = (nextPaths: string[]) => {
    setManualOrder(nextPaths);
    if (!isVirtualFolder) return;
    const childNames = nextPaths.map(basename);
    if (!isManualSort) {
      const manualSort: BaseSort[] = [{ property: "manual", direction: "asc" }];
      setVirtualSort(manualSort);
      void patchFolderBase({
        sort: manualSort,
        manual_order: childNames,
      }).catch((err: unknown) => setNotice(String(err)));
      return;
    }
    void patchFolderBase({ manual_order: childNames }).catch((err: unknown) =>
      setNotice(String(err)),
    );
  };

  const handleResetToDefault = async () => {
    setLayoutOverride(null);
    setVirtualSort(null);
    setManualOrder(null);
    setFoldersFirstOverride(null);
    await resetFolderBase();
  };

  const handleSaveAsBase = async () => {
    const saved = await saveFolderAsBase();
    setNotice(`Saved ${saved.path}`);
  };

  const viewData = result?.view_data ?? {};
  const imageProperty = typeof viewData.image === "string" ? viewData.image : undefined;

  // Table renders a flat row list; flatten groups into headers + rows.
  const groupedItems = useMemo(
    () => groupedBaseRows(viewType, visibleRows, result?.groups ?? []),
    [viewType, visibleRows, result?.groups],
  );

  const virtualizer = useVirtualizer({
    count: groupedItems.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
  });

  useBaseTableKeyboard({
    target: scrollRef.current,
    items: groupedItems,
    selectedIndex: selection,
    onSelectIndex: setSelection,
    onOpenRow: (row) => onRowClick(row),
    scrollToIndex: (index) => virtualizer.scrollToIndex(index, { align: "auto" }),
  });

  useEventListener<KeyboardEvent>(selectionRootRef.current, "keydown", (event) => {
    entrySelection.handleKeyDown(event);
  });

  const body =
    viewType === "cards" ? (
      <CardsBody
        rows={displayRows}
        selectedPaths={selectedPaths}
        onOpenRow={entrySelection.openRow}
        columns={columns}
        cardSize={typeof viewData.cardSize === "number" ? viewData.cardSize : undefined}
        imageProperty={imageProperty}
        imageAspectRatio={typeof viewData.imageAspectRatio === "number" ? viewData.imageAspectRatio : 1}
        onRefresh={refresh}
        onRenameRow={(row) => void entrySelection.rename(row)}
        onDeleteRow={(row) => void entrySelection.deleteRow(row)}
        onDuplicateRow={(row) => void duplicateEntry(row.path).catch((err: unknown) => setNotice(String(err)))}
        allowReorder={isManualSort}
        onReorder={handleManualReorder}
        onMoveToFolder={(sourcePath, targetFolderPath) =>
          void moveToFolder(sourcePath, targetFolderPath).catch((err: unknown) =>
            setNotice(String(err)),
          )
        }
        onMoveSelectedToFolder={(sourcePaths, targetFolderPath) =>
          void entrySelection.moveToFolder(sourcePaths, targetFolderPath)
        }
      />
    ) : viewType === "list" ? (
      <ListBody
        rows={displayRows}
        selectedPaths={selectedPaths}
        onOpenRow={entrySelection.openRow}
        columns={columns}
        sort={activeSort}
        onSortColumn={(_columnId, nextSort) => handleSortChange(nextSort)}
        allowReorder={isManualSort}
        onReorder={handleManualReorder}
        onMoveToFolder={(sourcePath, targetFolderPath) =>
          void moveToFolder(sourcePath, targetFolderPath).catch((err: unknown) =>
            setNotice(String(err)),
          )
        }
        onMoveSelectedToFolder={(sourcePaths, targetFolderPath) =>
          void entrySelection.moveToFolder(sourcePaths, targetFolderPath)
        }
        onDeleteRow={(row) =>
          void entrySelection.deleteRow(row)
        }
        onRenameRow={(row) => void entrySelection.rename(row)}
        onDuplicateRow={(row) => void duplicateEntry(row.path).catch((err: unknown) => setNotice(String(err)))}
      />
    ) : viewType === "kanban" ? (
      <KanbanBody result={result} visibleRows={displayRows} columns={columns} />
    ) : (
      <TableBody
        items={groupedItems}
        virtualizer={virtualizer}
        columns={columns}
        gridTemplateColumns={gridTemplateColumns}
        onRowClick={onRowClick}
        onCellClick={onCellClick}
        selectedIndex={selection}
      />
    );

  return (
    <section
      ref={selectionRootRef}
      aria-label="Base contents"
      className="flex h-full min-h-0 flex-col bg-[var(--sat-surface-1)]"
      onClickCapture={(event) => {
        captureBasesClick(tab.id, folderPaths, event.nativeEvent);
      }}
    >
      <BasesToolbar
        path={tab.path}
        result={result}
        search={search}
        onSearch={setSearch}
        onView={(nextView) => {
          setLayoutOverride(null);
          setView(nextView);
        }}
        onNotice={setNotice}
        patch={patch}
        newItem={newItem}
        activeViewType={viewType}
        onLayoutChange={handleLayoutChange}
        activeSort={activeSort}
        onSortChange={handleSortChange}
        foldersFirst={foldersFirst}
        onToggleFoldersFirst={handleToggleFoldersFirst}
        onResetToDefault={handleResetToDefault}
        onSaveAsBase={handleSaveAsBase}
        onNavigateFolder={navigateFolder}
        onCreateNote={createNoteInFolder}
        onCreateFolder={createSubfolder}
        onRefresh={refresh}
        canGoBack={historyFlags.canGoBack}
        canGoForward={historyFlags.canGoForward}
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

      {selectedPaths.length > 0 && (
        <FolderSelectionBar
          selectedPaths={selectedPaths}
          rows={visibleRows}
          onMove={entrySelection.moveToFolder}
          onDelete={() => void entrySelection.deleteSelected()}
          onClear={entrySelection.clear}
        />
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
            <ContextMenuContent className="sat-type-compact">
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

      <BasesStatusBar
        result={result}
        loading={loading}
        page={page}
        onPage={setPage}
        onRefresh={() => void refresh()}
      />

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
    </section>
  );
}
