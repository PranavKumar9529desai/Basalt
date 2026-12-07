import { useEffect, useMemo, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { basename, folderPathFromUri, isFolderUri, useEventListener } from "@workspace/utils";
import { useViewServices, type ViewProps } from "@workspace/views";
import { formatCell } from "../lib/formatCell";
import { notifyBasesBenchReady } from "../lib/benchHook";
import { orderItemsByPaths } from "../lib/gridDrag";
import {
  isEditableColumn,
  isEditableNotePath,
  parseEditedCellValue,
  resolveManualPathOrder,
} from "../lib/table";
import { upsertFrontmatterProperty } from "../lib/frontmatter";
import { useBaseTable } from "../hooks/useBaseTable";
import { useBaseConfigActions } from "../hooks/useBaseConfigActions";
import { useFolderBaseActions } from "../hooks/useFolderBaseActions";
import { useFolderEntrySelection } from "../hooks/useFolderEntrySelection";
import { captureBasesClick, useNoteActions } from "../hooks/useNoteActions";
import type { BaseLayoutId, BaseRow, BaseResult } from "../types";
import { CellEditor } from "./CellEditor";
import { BasesLoadingState } from "./BasesLoadingState";
import { BasesToolbar } from "./BasesToolbar";
import { BaseTableGrid } from "./BaseTableGrid";
import { CardsBody } from "./CardsBody";
import { ListBody } from "./ListBody";
import { FolderEntryDialogs } from "./FolderEntryDialogs";
import { tabHistoryFlags } from "../lib/tabHistoryFlags";
import { type BaseSort, sortBaseRows } from "./ListBody.helpers";
import { KanbanBody } from "./KanbanBody";

const LOADING_SKELETON_DELAY_MS = 120;

export function BasesView({ tab }: ViewProps) {
  const services = useViewServices();
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 150);
    return () => clearTimeout(timer);
  }, [search]);
  const { result, error, loading, view, setView, refresh } = useBaseTable(tab, debouncedSearch);
  const [showLoadingSkeleton, setShowLoadingSkeleton] = useState(false);
  useEffect(() => {
    if (!loading || result) {
      setShowLoadingSkeleton(false);
      return;
    }
    const timer = setTimeout(() => setShowLoadingSkeleton(true), LOADING_SKELETON_DELAY_MS);
    return () => clearTimeout(timer);
  }, [loading, result]);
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
  const [layoutOverride, setLayoutOverride] = useState<BaseLayoutId | null>(null);
  const [virtualSort, setVirtualSort] = useState<BaseSort[] | null>(null);
  const [manualOrder, setManualOrder] = useState<string[] | null>(null);
  const [foldersFirstOverride, setFoldersFirstOverride] = useState<boolean | null>(null);
  const [editing, setEditing] = useState<{
    row: BaseRow;
    column: BaseResult["columns"][number];
    value: string;
  } | null>(null);
  const isVirtualFolder = isFolderUri(tab.path) && !result?.backing_base_path;
  const viewType = layoutOverride ?? result?.view_type ?? "cards";
  const isFolderEntrySurface = isFolderUri(tab.path) && (viewType === "cards" || viewType === "list");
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
    selectionEnabled: isFolderEntrySurface,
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
    entrySelection.clear();
    entrySelection.closeDialog();
    setEditing(null);
    setLayoutOverride(null);
    setVirtualSort(null);
    setManualOrder(null);
    setFoldersFirstOverride(null);
  }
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
    const cell = parseEditedCellValue(row.cells[column.id], column.kind, text);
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

  const handleLayoutChange = (nextType: BaseLayoutId) => {
    setLayoutOverride(nextType);
    if (isVirtualFolder && (nextType === "cards" || nextType === "list")) {
      void patchFolderBase({ view_type: nextType }).catch((err: unknown) =>
        setNotice(String(err)),
      );
    }
  };

  useEventListener(window, "keydown", (event) => {
    if (!(event instanceof KeyboardEvent)) return;
    if (!(event.metaKey || event.ctrlKey) || !event.shiftKey) return;
    if (event.key !== "PageUp" && event.key !== "PageDown") return;
    const views = result?.views ?? [];
    if (views.length <= 1) return;
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable)
    ) {
      return;
    }
    event.preventDefault();
    const currentIdx = Math.max(0, views.indexOf(result?.view ?? views[0]));
    const delta = event.key === "PageDown" ? 1 : -1;
    const nextIdx = (currentIdx + delta + views.length) % views.length;
    setLayoutOverride(null);
    setView(views[nextIdx]);
  });

  const handleSortChange = (nextSort: BaseSort[]) => {
    const switchingToManual = nextSort[0]?.property === "manual" && !isManualSort;
    let nextManualPaths = manualOrder;
    if (switchingToManual && !nextManualPaths) {
      nextManualPaths = result?.manual_order?.length
        ? resolveManualPathOrder(visibleRows, result.manual_order)
        : displayRows.map((row) => row.path);
      setManualOrder(nextManualPaths);
    }
    if (isVirtualFolder) {
      setVirtualSort(nextSort);
      const patchPayload = switchingToManual
        ? { sort: nextSort, manual_order: (nextManualPaths ?? []).map(basename) }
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
      void patchFolderBase({ sort: manualSort, manual_order: childNames }).catch(
        (err: unknown) => setNotice(String(err)),
      );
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
    setLayoutOverride(null);
    setVirtualSort(null);
    setManualOrder(null);
    setFoldersFirstOverride(null);
    const saved = await saveFolderAsBase();
    services.showNotice?.(`Saved ${saved.path}`);
  };

  const viewData = result?.view_data ?? {};
  const imageProperty = typeof viewData.image === "string" ? viewData.image : undefined;

  useEffect(() => {
    if (loading || !result) return;
    notifyBasesBenchReady({
      path: tab.path,
      rowCount: displayRows.length,
      viewType,
      viewName: result.view,
      total: result.total,
    });
  }, [loading, result, tab.path, displayRows, viewType]);

  const folderEntryProps = isFolderEntrySurface
    ? {
        rows: displayRows,
        columns,
        folderPath: isFolderUri(tab.path) ? folderPathFromUri(tab.path) : undefined,
        onRefresh: refresh,
        selectedPaths,
        onExtendSelection: entrySelection.extendSelectionTo,
        onOpenPath: openNote,
        onOpenRow: entrySelection.openRow,
        allowReorder: isManualSort,
        onReorder: handleManualReorder,
        onRenameRow: (row: BaseRow) => entrySelection.rename(row),
        onDeleteRow: (row: BaseRow) => void entrySelection.deleteRow(row),
        onDuplicateRow: (row: BaseRow) =>
          void duplicateEntry(row.path).catch((err: unknown) => setNotice(String(err))),
        onMoveToFolder: (sourcePath: string, targetFolderPath: string) =>
          void moveToFolder(sourcePath, targetFolderPath).catch((err: unknown) =>
            setNotice(String(err)),
          ),
        onMoveSelectedToFolder: (sourcePaths: string[], targetFolderPath: string) =>
          void entrySelection.moveToFolder(sourcePaths, targetFolderPath),
      }
    : {
        rows: displayRows,
        columns,
        folderPath: undefined,
        onRefresh: refresh,
        selectedPaths: [],
        onExtendSelection: undefined,
        onOpenPath: openNote,
        onOpenRow: undefined,
        allowReorder: false,
        onReorder: undefined,
        onRenameRow: undefined,
        onDeleteRow: undefined,
        onDuplicateRow: undefined,
        onMoveToFolder: undefined,
        onMoveSelectedToFolder: undefined,
      };

  const body =
    viewType === "cards" ? (
      <CardsBody
        {...folderEntryProps}
        cardSize={typeof viewData.cardSize === "number" ? viewData.cardSize : undefined}
        imageProperty={imageProperty}
        imageAspectRatio={typeof viewData.imageAspectRatio === "number" ? viewData.imageAspectRatio : 1}
        onRefresh={refresh}
      />
    ) : viewType === "list" ? (
      <ListBody
        {...folderEntryProps}
        sort={activeSort}
        onSortColumn={(_columnId, nextSort) => handleSortChange(nextSort)}
      />
    ) : viewType === "kanban" ? (
      <KanbanBody result={result} visibleRows={displayRows} columns={columns} />
    ) : (
      <BaseTableGrid
        key={navKey}
        rows={visibleRows}
        groups={result?.groups ?? []}
        columns={columns}
        gridTemplateColumns={gridTemplateColumns}
        onRowClick={onRowClick}
        onCellClick={onCellClick}
        onRefresh={refresh}
      />
    );

  return (
    /* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- handles bubbling folder-entry shortcuts from interactive child cards and rows */
    <section
      aria-label="Base contents"
      className="flex h-full min-h-0 flex-col bg-[var(--sat-surface-1)]"
      onClickCapture={(event) => {
        captureBasesClick(tab.id, folderPaths, event.nativeEvent);
      }}
      onKeyDown={(event) => {
        if (isFolderEntrySurface) {
          entrySelection.handleKeyDown(event);
        }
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
        selection={
          isFolderEntrySurface && selectedPaths.length > 0
            ? {
                selectedPaths,
                rows: displayRows,
                onMove: (sourcePaths, folderPath) =>
                  void entrySelection.moveToFolder(sourcePaths, folderPath),
                onDelete: () => void entrySelection.deleteSelected(),
                onClear: entrySelection.clear,
                onSelectAll: entrySelection.selectAll,
              }
            : undefined
        }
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
        showLoadingSkeleton ? (
          <BasesLoadingState isFolder={isFolderUri(tab.path)} />
        ) : (
          <div className="min-h-0 flex-1" />
        )
      ) : viewType === "table" ? (
        body
      ) : (
        <div className="min-h-0 flex-1">{body}</div>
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

      {editing && (
        <CellEditor
          value={editing.value}
          label={editing.column.name}
          onCommit={commitEdit}
          onCancel={() => setEditing(null)}
        />
      )}

      <FolderEntryDialogs
        dialog={entrySelection.dialog}
        onRenameValueChange={entrySelection.setRenameValue}
        onSubmitRename={() => void entrySelection.submitRename()}
        onConfirmDelete={() => void entrySelection.confirmDelete()}
        onClose={entrySelection.closeDialog}
      />
    </section>
  );
}
