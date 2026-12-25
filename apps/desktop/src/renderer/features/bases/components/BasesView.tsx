import { useEffect, useRef } from "react";
import type { ViewProps } from "@workspace/views";
import { formatCell } from "../lib/formatCell";
import { captureBasesClick } from "../hooks/useNoteActions";
import { useBasesController } from "../hooks/useBasesController";
import type { BaseLayoutId } from "../types";
import { BasesLayoutBody } from "./BasesLayoutBody";
import { BasesLoadingState } from "./BasesLoadingState";
import {
  mountBulkEditBar,
  type NativeBulkEditBarHandle,
  type NativeBulkEditBarOptions,
} from "./native/bulkEditBar";
import {
  mountBasesToolbar,
  type NativeBasesToolbarHandle,
  type NativeBasesToolbarInput,
} from "./native/toolbar";

export function BasesView({ tab }: ViewProps) {
  const sectionRef = useRef<HTMLElement>(null);
  const toolbarHostRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<NativeBasesToolbarHandle | null>(null);
  const bulkHostRef = useRef<HTMLDivElement>(null);
  const bulkRef = useRef<NativeBulkEditBarHandle | null>(null);
  const ctrl = useBasesController({ tab, sectionRef });

  const toolbarInputRef = useRef<NativeBasesToolbarInput | null>(null);
  const bulkInputRef = useRef<NativeBulkEditBarOptions | null>(null);
  const toolbarInput: NativeBasesToolbarInput = {
    path: tab.path,
    result: ctrl.result,
    search: ctrl.search,
    onSearch: ctrl.setSearch,
    onView: (nextView: string) => {
      ctrl.setLayoutOverride(null);
      ctrl.setView(nextView);
    },
    onNotice: ctrl.setNotice,
    patch: ctrl.patch,
    newItem: ctrl.newItem,
    activeViewType: ctrl.viewType,
    activeSort: ctrl.activeSort,
    onRefresh: ctrl.refresh,
  };
  const bulkInput: NativeBulkEditBarOptions = {
    selectedRowKeys: ctrl.activeSelectedPaths,
    rows: ctrl.visibleRows,
    columns: ctrl.columns,
    disabled: ctrl.propertyEditor.isMutating,
    apply: ctrl.propertyEditor.apply,
    optionsFor: ctrl.propertyEditor.options,
    onNotice: ctrl.setNotice,
    onClearSelection: () => {
      ctrl.setTableSelectedPaths([]);
    },
  };
  toolbarInputRef.current = toolbarInput;
  bulkInputRef.current = bulkInput;

  useEffect(() => {
    const host = toolbarHostRef.current;
    if (!host) return;
    const handle = mountBasesToolbar(toolbarInputRef.current!);
    toolbarRef.current = handle;
    host.appendChild(handle.element);
    return () => {
      handle.destroy();
      toolbarRef.current = null;
    };
  }, []);

  useEffect(() => {
    toolbarRef.current?.update(toolbarInput);
  });

  useEffect(() => {
    const host = bulkHostRef.current;
    if (!host) return;
    const handle = mountBulkEditBar(bulkInputRef.current!);
    bulkRef.current = handle;
    host.appendChild(handle.element);
    return () => {
      handle.destroy();
      bulkRef.current = null;
    };
  }, []);

  useEffect(() => {
    bulkRef.current?.update(bulkInput);
  });

  return (
    <section
      ref={sectionRef}
      aria-label="Base contents"
      className="flex h-full min-h-0 flex-col bg-[var(--sat-surface-1)]"
      onClickCapture={(event) => {
        captureBasesClick(tab.id, event.nativeEvent);
      }}
    >
      <div ref={toolbarHostRef} className="contents" />
      <div ref={bulkHostRef} className="contents" />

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
          <BasesLoadingState />
        ) : (
          <div className="min-h-0 flex-1" />
        )
      ) : (
        <BasesLayoutBody
          viewType={ctrl.viewType as BaseLayoutId}
          context={{
            navKey: ctrl.navKey,
            result: ctrl.result,
            visibleRows: ctrl.visibleRows,
            sparseRows: ctrl.sparseRows,
            columns: ctrl.columns,
            viewData: ctrl.viewData,
            gridTemplateColumns: ctrl.gridTemplateColumns,
            rowHeight: ctrl.rowHeight,
            activeSort: ctrl.activeSort,
            tableSelectedPaths: ctrl.tableSelectedPaths,
            groupByProp: ctrl.groupByProp,
            imageProperty: ctrl.imageProperty,
            refresh: ctrl.refresh,
            ensureRange: ctrl.ensureRange,
            onNotice: ctrl.setNotice,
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
    </section>
  );
}
