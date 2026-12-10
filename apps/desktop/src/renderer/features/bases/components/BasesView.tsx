import { useRef } from "react";
import { isFolderUri } from "@workspace/utils";
import { Button } from "@workspace/ui/components/ui/button";
import type { ViewProps } from "@workspace/views";
import { formatCell } from "../lib/formatCell";
import { tabHistoryFlags } from "../lib/tabHistoryFlags";
import { captureBasesClick } from "../hooks/useNoteActions";
import { useBasesController } from "../hooks/useBasesController";
import type { BaseLayoutId, BaseRow } from "../types";
import { BasesLayoutBody } from "./BasesLayoutBody";
import { BasesLoadingState } from "./BasesLoadingState";
import { BasesToolbar } from "./BasesToolbar";
import { BulkEditBar } from "./BulkEditBar";
import { FolderEntryDialogs } from "./FolderEntryDialogs";

export function BasesView({ tab }: ViewProps) {
  const sectionRef = useRef<HTMLElement>(null);
  const ctrl = useBasesController({ tab, sectionRef });
  const historyFlags = tabHistoryFlags(tab);

  return (
    /* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- handles bubbling folder-entry shortcuts from interactive child cards and rows */
    <section
      ref={sectionRef}
      aria-label="Base contents"
      className="flex h-full min-h-0 flex-col bg-[var(--sat-surface-1)]"
      onClickCapture={(event) => {
        captureBasesClick(tab.id, ctrl.folderPaths, event.nativeEvent);
      }}
      onKeyDown={(event) => {
        if (ctrl.isFolderEntrySurface) {
          ctrl.entrySelection.handleKeyDown(event);
        }
      }}
    >
      <BasesToolbar
        path={tab.path}
        result={ctrl.result}
        search={ctrl.search}
        onSearch={ctrl.setSearch}
        onView={(nextView) => {
          ctrl.setLayoutOverride(null);
          ctrl.setView(nextView);
        }}
        onNotice={ctrl.setNotice}
        patch={ctrl.patch}
        newItem={ctrl.newItem}
        activeViewType={ctrl.viewType}
        onLayoutChange={ctrl.handleLayoutChange}
        activeSort={ctrl.activeSort}
        onSortChange={ctrl.handleSortChange}
        foldersFirst={ctrl.foldersFirst}
        onToggleFoldersFirst={ctrl.handleToggleFoldersFirst}
        onResetToDefault={ctrl.handleResetToDefault}
        onSaveAsBase={ctrl.handleSaveAsBase}
        onNavigateFolder={ctrl.folderActions.navigateFolder}
        onCreateNote={ctrl.folderActions.createNoteInFolder}
        onCreateFolder={ctrl.folderActions.createSubfolder}
        onRefresh={ctrl.refresh}
        canGoBack={historyFlags.canGoBack}
        canGoForward={historyFlags.canGoForward}
        selection={
          ctrl.isFolderEntrySurface && ctrl.entrySelection.selectedPaths.length > 0
            ? {
                selectedPaths: ctrl.entrySelection.selectedPaths,
                rows: ctrl.displayRows,
                onMove: (sourcePaths, folderPath) =>
                  void ctrl.entrySelection.moveToFolder(sourcePaths, folderPath),
                onDelete: () => void ctrl.entrySelection.deleteSelected(),
                onClear: ctrl.entrySelection.clear,
                onSelectAll: ctrl.entrySelection.selectAll,
              }
            : undefined
        }
      />

      <BulkEditBar
        selectedRowKeys={ctrl.activeSelectedPaths}
        rows={ctrl.visibleRows}
        columns={ctrl.columns}
        disabled={ctrl.propertyEditor.isMutating}
        apply={ctrl.propertyEditor.apply}
        optionsFor={ctrl.propertyEditor.options}
        onNotice={ctrl.setNotice}
        onClearSelection={() => {
          ctrl.entrySelection.clear();
          ctrl.setTableSelectedPaths([]);
        }}
      />

      {ctrl.dragAdoptionNotice && (
        <output className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-3 py-1 sat-type-compact text-[var(--sat-text-secondary)]">
          <span>{ctrl.dragAdoptionNotice}</span>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => ctrl.setDragAdoptionNotice(null)}
          >
            Dismiss
          </Button>
        </output>
      )}

      {ctrl.notice && (
        <div className="shrink-0 border-b border-[var(--sat-state-warning)]/30 px-3 py-1 sat-type-compact text-[var(--sat-state-warning)]">
          {ctrl.notice}
        </div>
      )}

      {ctrl.error && (
        <div className="shrink-0 border-b border-[var(--sat-state-danger)]/30 px-3 py-2 sat-type-compact text-[var(--sat-state-danger)]">
          {ctrl.error}
        </div>
      )}
      {ctrl.result && ctrl.result.errors.length > 0 && (
        <div className="shrink-0 border-b border-[var(--sat-state-warning)]/30 px-3 py-2 sat-type-compact text-[var(--sat-state-warning)]">
          {ctrl.result.errors.length} row{ctrl.result.errors.length === 1 ? "" : "s"} could not be read.
        </div>
      )}

      {ctrl.loading && !ctrl.result ? (
        ctrl.showLoadingSkeleton ? (
          <BasesLoadingState isFolder={isFolderUri(tab.path)} />
        ) : (
          <div className="min-h-0 flex-1" />
        )
      ) : (
        <BasesLayoutBody
          viewType={ctrl.viewType as BaseLayoutId}
          context={{
            tabPath: tab.path,
            navKey: ctrl.navKey,
            result: ctrl.result,
            visibleRows: ctrl.visibleRows,
            displayRows: ctrl.displayRows,
            columns: ctrl.columns,
            viewData: ctrl.viewData,
            gridTemplateColumns: ctrl.gridTemplateColumns,
            rowHeight: ctrl.rowHeight,
            activeSort: ctrl.activeSort,
            isFolderEntrySurface: ctrl.isFolderEntrySurface,
            isManualSort: ctrl.isManualSort,
            selectedPaths: ctrl.activeSelectedPaths,
            tableSelectedPaths: ctrl.tableSelectedPaths,
            groupByProp: ctrl.groupByProp,
            imageProperty: ctrl.imageProperty,
            refresh: ctrl.refresh,
            ensureRange: ctrl.ensureRange,
            openNote: ctrl.openNote,
            openRow: ctrl.openRow,
            onRowClick: ctrl.onRowClick,
            previewColumnIds: ctrl.previewColumnIds,
            onPreviewColumnOrder: ctrl.onPreviewColumnOrder,
            onReorderColumns: ctrl.onReorderColumns,
            editor: ctrl.propertyEditor,
            onToggleTableRowSelection: ctrl.handleToggleTableRowSelection,
            onDropToGroup: ctrl.handleDropToGroup,
            onSortChange: ctrl.handleSortChange,
            onResizeColumn: ctrl.handleResizeColumn,
            onManualReorder: ctrl.handleManualReorder,
            onExtendSelection: ctrl.entrySelection.extendSelectionTo,
            onOpenRow: ctrl.entrySelection.openRow,
            onRenameRow: (row: BaseRow) => ctrl.entrySelection.rename(row),
            onDeleteRow: (row: BaseRow) => void ctrl.entrySelection.deleteRow(row),
            onDuplicateRow: (row: BaseRow) =>
              void ctrl.folderActions
                .duplicateEntry(row.path)
                .catch((err: unknown) => ctrl.setNotice(String(err))),
            onMoveToFolder: (sourcePath: string, targetFolderPath: string) =>
              void ctrl.folderActions
                .moveToFolder(sourcePath, targetFolderPath)
                .catch((err: unknown) => ctrl.setNotice(String(err))),
            onMoveSelectedToFolder: (sourcePaths: string[], targetFolderPath: string) =>
              void ctrl.entrySelection.moveToFolder(sourcePaths, targetFolderPath),
          }}
        />
      )}

      {ctrl.result && Object.keys(ctrl.result.summaries).length > 0 && (
        <div
          className="sticky bottom-0 grid border-t border-[var(--sat-layout-border)] bg-[var(--sat-surface-3)] sat-type-compact text-[var(--sat-text-primary)]"
          style={{ gridTemplateColumns: ctrl.gridTemplateColumns }}
        >
          {ctrl.columns.map((column) => (
            <div key={column.id} className="truncate px-3 py-1 tabular-nums">
              {formatCell(ctrl.result?.summaries[column.id])}
            </div>
          ))}
        </div>
      )}

      <FolderEntryDialogs
        dialog={ctrl.entrySelection.dialog}
        onRenameValueChange={ctrl.entrySelection.setRenameValue}
        onSubmitRename={() => void ctrl.entrySelection.submitRename()}
        onConfirmDelete={() => void ctrl.entrySelection.confirmDelete()}
        onClose={ctrl.entrySelection.closeDialog}
      />
    </section>
  );
}
