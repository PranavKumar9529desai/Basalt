import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { basename, folderPathFromUri, isFolderUri, useEventListener } from "@workspace/utils";
import { Button } from "@workspace/ui/components/ui/button";
import { useViewServices, type ViewProps } from "@workspace/views";
import { collectTagSuggestions, computeGridTemplateColumns, formatCell } from "../lib/formatCell";
import { notifyBasesBenchReady } from "../lib/benchHook";
import type { NotePropertyMutation } from "../lib/commands";
import { orderItemsByPaths } from "../lib/gridDrag";
import { resolveManualPathOrder } from "../lib/table";
import { useBaseTable } from "../hooks/useBaseTable";
import { useBaseConfigActions } from "../hooks/useBaseConfigActions";
import { useFolderBaseActions } from "../hooks/useFolderBaseActions";
import { useFolderEntrySelection } from "../hooks/useFolderEntrySelection";
import { captureBasesClick, useNoteActions } from "../hooks/useNoteActions";
import { usePropertyMutation } from "../hooks/usePropertyMutation";
import type { BaseLayoutId, BaseRow } from "../types";
import { BasesLoadingState } from "./BasesLoadingState";
import { BasesToolbar } from "./BasesToolbar";
import { BaseTableGrid, type TableRowHeight } from "./BaseTableGrid";
import { BulkEditBar } from "./BulkEditBar";
import { CardsBody } from "./CardsBody";
import { ListBody } from "./ListBody";
import { FolderEntryDialogs } from "./FolderEntryDialogs";
import { tabHistoryFlags } from "../lib/tabHistoryFlags";
import { type BaseSort, sortBaseRows } from "./ListBody.helpers";
import { KanbanBody } from "./KanbanBody";

const LOADING_SKELETON_DELAY_MS = 120;

export function BasesView({ tab }: ViewProps) {
  const services = useViewServices();
  const sectionRef = useRef<HTMLElement>(null);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 150);
    return () => clearTimeout(timer);
  }, [search]);
  const { result, error, loading, view, setView, refresh, ensureRange } =
    useBaseTable(tab, debouncedSearch);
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
  const folderActions = useFolderBaseActions(tab.id, tab.path, refresh);
  const visibleRows = useMemo(() => result?.rows ?? [], [result]);
  const folderPaths = useMemo(
    () => new Set(visibleRows.filter((row) => row.is_folder).map((row) => row.path)),
    [visibleRows],
  );
  const noteScope = useMemo(() => ({ tabId: tab.id, folderPaths }), [tab.id, folderPaths]);
  const { openNote } = useNoteActions(noteScope);
  const [notice, setNotice] = useState<string | null>(null);
  const [dragAdoptionNotice, setDragAdoptionNotice] = useState<string | null>(null);
  const [layoutOverride, setLayoutOverride] = useState<BaseLayoutId | null>(null);
  const [virtualSort, setVirtualSort] = useState<BaseSort[] | null>(null);
  const [manualOrder, setManualOrder] = useState<string[] | null>(null);
  const [foldersFirstOverride, setFoldersFirstOverride] = useState<boolean | null>(null);
  const [columnSizeOverrides, setColumnSizeOverrides] = useState<Record<string, number>>({});
  const [tableSelectedPaths, setTableSelectedPaths] = useState<string[]>([]);

  const propertyMutation = usePropertyMutation({
    containerRef: sectionRef,
    onRefresh: refresh,
    onNotice: setNotice,
  });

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
    if (isManualSort) return manualOrder ? orderItemsByPaths(visibleRows, manualOrder) : visibleRows;
    if (!isVirtualFolder || (virtualSort === null && foldersFirstOverride === null)) return visibleRows;
    return sortBaseRows(visibleRows, activeSort, foldersFirst);
  }, [isManualSort, manualOrder, isVirtualFolder, virtualSort, foldersFirstOverride, activeSort, foldersFirst, visibleRows]);
  const entrySelection = useFolderEntrySelection({
    rows: visibleRows,
    orderedRows: displayRows,
    tab,
    selectionEnabled: isFolderEntrySurface,
    deleteEntry: folderActions.deleteEntry,
    refresh,
    openPath: openNote,
    onError: setNotice,
  });
  const { selectedPaths } = entrySelection;
  const activeSelectedPaths = isFolderEntrySurface ? selectedPaths : tableSelectedPaths;

  const navKey = `${tab.id}:${tab.path}:${tab.docEpoch ?? 0}`;
  const [prevNavKey, setPrevNavKey] = useState(navKey);
  if (prevNavKey !== navKey) {
    setPrevNavKey(navKey);
    setNotice(null);
    setDragAdoptionNotice(null);
    entrySelection.clear();
    entrySelection.closeDialog();
    setTableSelectedPaths([]);
    setLayoutOverride(null);
    setVirtualSort(null);
    setManualOrder(null);
    setFoldersFirstOverride(null);
    setColumnSizeOverrides({});
    propertyMutation.resetHistory();
  }

  const columns = useMemo(() => result?.columns ?? [], [result]);
  const viewData = useMemo(() => result?.view_data ?? {}, [result]);
  const persistedColumnSizes = useMemo(() => {
    const raw = viewData.columnSize;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    return raw as Record<string, number>;
  }, [viewData]);

  const gridTemplateColumns = useMemo(
    () =>
      computeGridTemplateColumns(columns, {
        ...persistedColumnSizes,
        ...columnSizeOverrides,
      }),
    [columns, columnSizeOverrides, persistedColumnSizes],
  );

  const tagSuggestions = useMemo(
    () => collectTagSuggestions(visibleRows),
    [visibleRows],
  );

  const onRowClick = (row: BaseRow, event?: ReactMouseEvent) =>
    openNote(row.path, event);

  const handleBatchMutate = useCallback(
    async (mutations: NotePropertyMutation[]) => {
      await propertyMutation.mutate(mutations);
    },
    [propertyMutation],
  );

  const handleToggleTableRowSelection = useCallback(
    (path: string, shiftKey: boolean) => {
      setTableSelectedPaths((prev) => {
        if (shiftKey && prev.length > 0) {
          const last = prev[prev.length - 1]!;
          const paths = displayRows.map((row) => row.path);
          const a = paths.indexOf(last);
          const b = paths.indexOf(path);
          if (a >= 0 && b >= 0) {
            const slice = paths.slice(Math.min(a, b), Math.max(a, b) + 1);
            return Array.from(new Set([...prev, ...slice]));
          }
        }
        return prev.includes(path) ? prev.filter((item) => item !== path) : [...prev, path];
      });
    },
    [displayRows],
  );

  const groupByProp = result?.view_state.group_by?.property ?? null;
  const handleDropToGroup = useCallback(
    (rowPath: string, groupKey: string) =>
      propertyMutation.dropToGroup(groupByProp, rowPath, groupKey, folderActions.moveToFolder),
    [folderActions.moveToFolder, groupByProp, propertyMutation],
  );

  const handleResizeColumn = useCallback(
    (columnId: string, width: number) => {
      setColumnSizeOverrides((prev) => ({ ...prev, [columnId]: width }));
      if (isVirtualFolder) return;
      const nextSizes = { ...persistedColumnSizes, ...columnSizeOverrides, [columnId]: width };
      void patch({ view_data: { ...viewData, columnSize: nextSizes } }).catch((err: unknown) =>
        setNotice(String(err)),
      );
    },
    [columnSizeOverrides, isVirtualFolder, patch, persistedColumnSizes, viewData],
  );

  const historyFlags = tabHistoryFlags(tab);

  const handleLayoutChange = (nextType: BaseLayoutId) => {
    setLayoutOverride(nextType);
    if (isVirtualFolder && (nextType === "cards" || nextType === "list")) {
      void folderActions.patchFolderBase({ view_type: nextType }).catch((err: unknown) => setNotice(String(err)));
    }
  };

  useEventListener(window, "keydown", (event) => {
    if (!(event instanceof KeyboardEvent) || !(event.metaKey || event.ctrlKey) || !event.shiftKey) return;
    if (event.key !== "PageUp" && event.key !== "PageDown") return;
    const views = result?.views ?? [];
    if (views.length <= 1) return;
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
    event.preventDefault();
    const currentIdx = Math.max(0, views.indexOf(result?.view ?? views[0]));
    const nextIdx = (currentIdx + (event.key === "PageDown" ? 1 : -1) + views.length) % views.length;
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
      void folderActions.patchFolderBase(patchPayload).catch((err: unknown) => setNotice(String(err)));
      return;
    }
    void patch({ sort: nextSort.length ? nextSort : null }).catch((err: unknown) => setNotice(String(err)));
  };

  const handleToggleFoldersFirst = () => {
    const next = !foldersFirst;
    setFoldersFirstOverride(next);
    if (isVirtualFolder) {
      void folderActions.patchFolderBase({ folders_first: next }).catch((err: unknown) => setNotice(String(err)));
    }
  };

  const handleManualReorder = (nextPaths: string[]) => {
    setManualOrder(nextPaths);
    if (!isVirtualFolder) return;
    const childNames = nextPaths.map(basename);
    if (!isManualSort) {
      const manualSort: BaseSort[] = [{ property: "manual", direction: "asc" }];
      setVirtualSort(manualSort);
      setDragAdoptionNotice("Switched sort to Manual order to preserve your card arrangement.");
      void folderActions.patchFolderBase({ sort: manualSort, manual_order: childNames }).catch((err: unknown) => setNotice(String(err)));
      return;
    }
    void folderActions.patchFolderBase({ manual_order: childNames }).catch((err: unknown) => setNotice(String(err)));
  };

  const handleResetToDefault = async () => {
    setLayoutOverride(null);
    setVirtualSort(null);
    setManualOrder(null);
    setFoldersFirstOverride(null);
    setDragAdoptionNotice(null);
    await folderActions.resetFolderBase();
  };

  const handleSaveAsBase = async () => {
    setLayoutOverride(null);
    setVirtualSort(null);
    setManualOrder(null);
    setFoldersFirstOverride(null);
    const saved = await folderActions.saveFolderAsBase();
    services.showNotice?.(`Saved ${saved.path}`);
  };

  const imageProperty =
    typeof viewData.image === "string" ? viewData.image : undefined;
  const rowHeight = (
    typeof viewData.rowHeight === "string" ? viewData.rowHeight : "short"
  ) as TableRowHeight;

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

  const folderEntryProps = {
    rows: displayRows,
    columns,
    onRefresh: refresh,
    onOpenPath: openNote,
    selectedPaths: isFolderEntrySurface ? selectedPaths : tableSelectedPaths,
    ...(isFolderEntrySurface
      ? {
          folderPath: isFolderUri(tab.path) ? folderPathFromUri(tab.path) : undefined,
          onExtendSelection: entrySelection.extendSelectionTo,
          onOpenRow: entrySelection.openRow,
          allowReorder: isManualSort,
          onReorder: handleManualReorder,
          onRenameRow: (row: BaseRow) => entrySelection.rename(row),
          onDeleteRow: (row: BaseRow) => void entrySelection.deleteRow(row),
          onDuplicateRow: (row: BaseRow) =>
            void folderActions.duplicateEntry(row.path).catch((err: unknown) => setNotice(String(err))),
          onMoveToFolder: (sourcePath: string, targetFolderPath: string) =>
            void folderActions.moveToFolder(sourcePath, targetFolderPath).catch((err: unknown) =>
              setNotice(String(err)),
            ),
          onMoveSelectedToFolder: (sourcePaths: string[], targetFolderPath: string) =>
            void entrySelection.moveToFolder(sourcePaths, targetFolderPath),
        }
      : { allowReorder: false }),
  };

  const body =
    viewType === "cards" ? (
      <CardsBody
        {...folderEntryProps}
        groups={result?.groups ?? []}
        cardSize={typeof viewData.cardSize === "number" ? viewData.cardSize : undefined}
        imageProperty={imageProperty}
        imageAspectRatio={
          typeof viewData.imageAspectRatio === "number" ? viewData.imageAspectRatio : 1
        }
        onMutateCell={propertyMutation.mutateCell}
        tagSuggestions={tagSuggestions}
        onDropToGroup={groupByProp ? handleDropToGroup : undefined}
        onVisibleRangeChange={ensureRange}
        onRefresh={refresh}
      />
    ) : viewType === "list" ? (
      <ListBody
        {...folderEntryProps}
        sort={activeSort}
        onSortColumn={(_columnId, nextSort) => handleSortChange(nextSort)}
        onMutateCell={propertyMutation.mutateCell}
        tagSuggestions={tagSuggestions}
        onVisibleRangeChange={ensureRange}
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
        rowHeight={rowHeight}
        sort={activeSort}
        onSortColumn={(_columnId, nextSort) => handleSortChange(nextSort)}
        onResizeColumn={handleResizeColumn}
        onRowClick={onRowClick}
        onOpenPath={openNote}
        onMutateCell={propertyMutation.mutateCell}
        onBatchMutate={handleBatchMutate}
        onVisibleRangeChange={ensureRange}
        selectedPaths={tableSelectedPaths}
        onToggleRowSelection={handleToggleTableRowSelection}
        tagSuggestions={tagSuggestions}
        onDropToGroup={groupByProp ? handleDropToGroup : undefined}
        onRefresh={refresh}
      />
    );

  return (
    /* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- handles bubbling folder-entry shortcuts from interactive child cards and rows */
    <section
      ref={sectionRef}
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
        onNavigateFolder={folderActions.navigateFolder}
        onCreateNote={folderActions.createNoteInFolder}
        onCreateFolder={folderActions.createSubfolder}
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

      <BulkEditBar
        selectedPaths={activeSelectedPaths}
        columns={columns}
        disabled={propertyMutation.isMutating}
        onApply={handleBatchMutate}
        onClearSelection={() => {
          entrySelection.clear();
          setTableSelectedPaths([]);
        }}
      />

      {dragAdoptionNotice && (
        <output className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-3 py-1 sat-type-compact text-[var(--sat-text-secondary)]">
          <span>{dragAdoptionNotice}</span>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => setDragAdoptionNotice(null)}
          >
            Dismiss
          </Button>
        </output>
      )}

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
