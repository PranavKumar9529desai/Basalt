/**
 * Native Bases `BasaltView` composition (ADR-0151): section shell, toolbar,
 * bulk-edit bar, notices/errors, active layout body, summary footer, and click
 * capture. Zero React imports.
 */
import type {
  BasaltView,
  ViewMountContext,
  ViewStateUpdateMeta,
  WorkspaceLeafHandle,
} from "@workspace/app-api";
import { captureBasesClick } from "../../lib/noteActions";
import { formatCell } from "../../lib/formatCell";
import {
  createBasesController,
  type BasesControllerState,
} from "../../lib/basesController";
import type { BaseTableTab } from "../../lib/baseTableController";
import type {
  BaseCellValue,
  BaseColumn,
  BaseLayoutId,
  BaseRow,
} from "../../types";
import { mountBulkEditBar, type NativeBulkEditBarHandle } from "./bulkEditBar";
import { mountBasesToolbar, type NativeBasesToolbarHandle } from "./toolbar";
import {
  mountNativeLayoutBody,
  type BaseLayoutRenderContext,
  type NativeLayoutBodyHandle,
} from "./layoutBody";

const ROW_SKELETON_COUNT = 8;

export interface NativeBasesViewOptions {
  readonly tab: BaseTableTab;
  readonly source?: {
    source: string;
    thisPath?: string;
    saveTarget?: string;
  };
}

export interface NativeBasesViewHandle {
  readonly element: HTMLElement;
  updateTab(tab: BaseTableTab): void;
  getViewState(): { type: "base"; view?: string; page: number };
  destroy(): void;
}

function createLoadingSkeleton(): HTMLElement {
  const output = document.createElement("output");
  output.setAttribute("aria-label", "Loading base…");
  output.dataset.basesLoading = "base";
  output.className = "block min-h-0 flex-1 overflow-hidden p-4";
  const sr = document.createElement("span");
  sr.className = "sr-only";
  sr.textContent = "Loading base…";
  const surface = document.createElement("div");
  surface.className =
    "flex flex-col overflow-hidden rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)]";
  const header = document.createElement("div");
  header.className =
    "grid grid-cols-3 gap-4 border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-3 py-2";
  for (const width of ["w-24", "w-20", "w-16"]) {
    const bar = document.createElement("div");
    bar.className = `h-3 ${width} rounded bg-[var(--sat-surface-3)] animate-pulse motion-reduce:animate-none`;
    header.appendChild(bar);
  }
  surface.appendChild(header);
  for (let index = 0; index < ROW_SKELETON_COUNT; index += 1) {
    const row = document.createElement("div");
    row.className =
      "grid grid-cols-3 items-center gap-4 border-b border-[var(--sat-layout-border)]/60 px-3 py-2.5 last:border-b-0 animate-pulse motion-reduce:animate-none";
    for (const width of ["w-4/5", "w-1/2", "w-2/5"]) {
      const bar = document.createElement("div");
      bar.className = `h-3 ${width} rounded bg-[var(--sat-surface-2)]`;
      row.appendChild(bar);
    }
    surface.appendChild(row);
  }
  output.append(sr, surface);
  return output;
}

function createEmptyLoading(): HTMLElement {
  const empty = document.createElement("div");
  empty.className = "min-h-0 flex-1";
  return empty;
}

function readLeafPath(state: unknown): string {
  if (state && typeof state === "object") {
    const path = (state as { path?: unknown }).path;
    if (typeof path === "string") return path;
  }
  return "";
}

function tabFromLeafState(
  leaf: WorkspaceLeafHandle,
  rawState?: unknown,
): BaseTableTab {
  const state =
    rawState && typeof rawState === "object"
      ? (rawState as Record<string, unknown>)
      : leaf.state;
  const docEpoch =
    typeof state.docEpoch === "number" && Number.isFinite(state.docEpoch)
      ? state.docEpoch
      : undefined;
  return {
    id: leaf.id,
    path: readLeafPath(state),
    docEpoch,
    viewState:
      state.viewState && typeof state.viewState === "object"
        ? state.viewState
        : undefined,
  };
}

export function mountBasesView(
  containerEl: HTMLElement,
  options: NativeBasesViewOptions,
): NativeBasesViewHandle {
  const section = document.createElement("section");
  section.setAttribute("aria-label", "Base contents");
  section.className =
    "flex h-full min-h-0 flex-col bg-[var(--sat-surface-1)]";

  const toolbarHost = document.createElement("div");
  toolbarHost.className = "contents";
  const bulkHost = document.createElement("div");
  bulkHost.className = "contents";
  const messagesHost = document.createElement("div");
  messagesHost.className = "contents";
  const bodyHost = document.createElement("div");
  bodyHost.className = "contents";
  const footerHost = document.createElement("div");
  footerHost.className = "contents";
  section.append(toolbarHost, bulkHost, messagesHost, bodyHost, footerHost);

  let activeTab: BaseTableTab = { ...options.tab };
  let disposed = false;
  let layout: {
    viewType: BaseLayoutId;
    navKey: string;
    handle: NativeLayoutBodyHandle;
  } | null = null;
  let loadingMode: "skeleton" | "empty" | null = null;
  let toolbar: NativeBasesToolbarHandle | null = null;
  let bulk: NativeBulkEditBarHandle | null = null;
  let controller: ReturnType<typeof createBasesController> | null = null;

  const clickCapture = (event: Event) => {
    captureBasesClick(activeTab.id, event as MouseEvent);
  };
  section.addEventListener("click", clickCapture, true);

  function layoutContext(state: BasesControllerState): BaseLayoutRenderContext {
    const ctrl = controller!;
    return {
      navKey: state.navKey,
      result: state.result,
      visibleRows: state.visibleRows,
      sparseRows: state.sparseRows,
      columns: state.columns,
      viewData: state.viewData,
      columnSizes: state.columnSizes,
      gridTemplateColumns: state.gridTemplateColumns,
      rowHeight: state.rowHeight,
      activeSort: state.activeSort,
      tableSelectedPaths: state.tableSelectedPaths,
      groupByProp: state.groupByProp,
      imageProperty: state.imageProperty,
      refresh: state.result ? () => ctrl.refresh() : () => Promise.resolve(),
      ensureRange: (startIndex, endIndex) =>
        ctrl.ensureRange(startIndex, endIndex),
      onNotice: (message: string) => ctrl.setNotice(message),
      openNote: (path, eventOrMode) => ctrl.openNote(path, eventOrMode),
      openRow: (row: BaseRow, event?: MouseEvent) => ctrl.openRow(row, event),
      onRowClick: (row: BaseRow, event?: MouseEvent) =>
        ctrl.onRowClick(row, event),
      previewColumnIds: state.previewColumnIds,
      onPreviewColumnOrder: (ids) => ctrl.onPreviewColumnOrder(ids),
      onReorderColumns: (ids) => ctrl.onReorderColumns(ids),
      editor: state.propertyEditor,
      onToggleTableRowSelection: (path, shiftKey) =>
        ctrl.onToggleTableRowSelection(path, shiftKey),
      onDropToGroup: (rowId, groupValue: BaseCellValue | null) =>
        ctrl.onDropToGroup(rowId, groupValue),
      onSortChange: (nextSort) => ctrl.onSortChange(nextSort),
      onResizeColumn: (columnId, width) => ctrl.onResizeColumn(columnId, width),
    };
  }

  function renderMessages(
    notice: string | null,
    error: string | null,
    result: BasesControllerState["result"],
  ): void {
    const nodes: HTMLElement[] = [];
    if (notice) {
      const el = document.createElement("div");
      el.className =
        "shrink-0 border-b border-[var(--sat-state-warning)]/30 px-3 py-1 sat-type-compact text-[var(--sat-state-warning)]";
      el.textContent = notice;
      nodes.push(el);
    }
    if (error) {
      const el = document.createElement("div");
      el.className =
        "shrink-0 border-b border-[var(--sat-state-danger)]/30 px-3 py-2 sat-type-compact text-[var(--sat-state-danger)]";
      el.textContent = error;
      nodes.push(el);
    }
    if (result && result.errors.length > 0) {
      const el = document.createElement("div");
      el.className =
        "shrink-0 border-b border-[var(--sat-state-warning)]/30 px-3 py-2 sat-type-compact text-[var(--sat-state-warning)]";
      el.textContent = `${result.errors.length} row${
        result.errors.length === 1 ? "" : "s"
      } could not be read.`;
      nodes.push(el);
    }
    messagesHost.replaceChildren(...nodes);
  }

  function renderFooter(
    result: BasesControllerState["result"],
    columns: BaseColumn[],
    gridTemplateColumns: string,
  ): void {
    if (!result || Object.keys(result.summaries).length === 0) {
      footerHost.replaceChildren();
      return;
    }
    const footer = document.createElement("div");
    footer.className =
      "sticky bottom-0 grid border-t border-[var(--sat-layout-border)] bg-[var(--sat-surface-3)] sat-type-compact text-[var(--sat-text-primary)]";
    footer.style.gridTemplateColumns = gridTemplateColumns;
    for (const column of columns) {
      const cell = document.createElement("div");
      cell.className = "truncate px-3 py-1 tabular-nums";
      cell.textContent = formatCell(result.summaries[column.id]);
      footer.appendChild(cell);
    }
    footerHost.replaceChildren(footer);
  }

  function destroyLayout(): void {
    layout?.handle.destroy();
    layout = null;
  }

  function sync(): void {
    if (disposed || !controller) return;
    const state = controller.getState();
    const ctrl = controller;

    if (!toolbar) {
      toolbar = mountBasesToolbar({
        path: activeTab.path,
        result: state.result,
        search: state.search,
        onSearch: (value) => ctrl.setSearch(value),
        onView: (nextView) => {
          ctrl.setLayoutOverride(null);
          ctrl.setView(nextView);
        },
        onNotice: (message) => ctrl.setNotice(message),
        patch: (change) => ctrl.patch(change),
        newItem: () => ctrl.newItem(),
        activeViewType: state.viewType,
        activeSort: state.activeSort,
        onRefresh: () => ctrl.refresh(),
      });
      toolbarHost.appendChild(toolbar.element);
    } else {
      toolbar.update({
        path: activeTab.path,
        result: state.result,
        search: state.search,
        onSearch: (value) => ctrl.setSearch(value),
        onView: (nextView) => {
          ctrl.setLayoutOverride(null);
          ctrl.setView(nextView);
        },
        onNotice: (message) => ctrl.setNotice(message),
        patch: (change) => ctrl.patch(change),
        newItem: () => ctrl.newItem(),
        activeViewType: state.viewType,
        activeSort: state.activeSort,
        onRefresh: () => ctrl.refresh(),
      });
    }

    const bulkOptions = {
      selectedRowKeys: state.activeSelectedPaths,
      rows: state.visibleRows,
      columns: state.columns,
      disabled: state.propertyEditor.isMutating,
      apply: state.propertyEditor.apply,
      optionsFor: state.propertyEditor.options,
      onNotice: (message: string | null) => ctrl.setNotice(message),
      onClearSelection: () => ctrl.setTableSelectedPaths([]),
    };
    if (!bulk) {
      bulk = mountBulkEditBar(bulkOptions);
      bulkHost.appendChild(bulk.element);
    } else {
      bulk.update(bulkOptions);
    }

    renderMessages(state.notice, state.error, state.result);
    renderFooter(state.result, state.columns, state.gridTemplateColumns);

    if (state.loading && !state.result) {
      destroyLayout();
      const mode = state.showLoadingSkeleton ? "skeleton" : "empty";
      if (loadingMode !== mode) {
        loadingMode = mode;
        bodyHost.replaceChildren(
          mode === "skeleton" ? createLoadingSkeleton() : createEmptyLoading(),
        );
      }
      return;
    }
    loadingMode = null;

    const viewType = state.viewType as BaseLayoutId;
    if (
      !layout ||
      layout.viewType !== viewType ||
      (viewType === "table" && layout.navKey !== state.navKey)
    ) {
      destroyLayout();
      const context = layoutContext(state);
      layout = {
        viewType,
        navKey: state.navKey,
        handle: mountNativeLayoutBody(bodyHost, viewType, context),
      };
      return;
    }
    layout.handle.update(layoutContext(state));
  }

  controller = createBasesController({
    tab: activeTab,
    source: options.source,
    getContainer: () => section,
    onStateChange: () => sync(),
  });
  containerEl.replaceChildren(section);
  sync();

  return {
    element: section,
    updateTab(nextTab) {
      if (disposed) return;
      activeTab = { ...nextTab };
      controller?.updateTab(activeTab);
      sync();
    },
    getViewState() {
      return controller?.getViewState() ?? { type: "base", page: 0 };
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      section.removeEventListener("click", clickCapture, true);
      destroyLayout();
      toolbar?.destroy();
      toolbar = null;
      bulk?.destroy();
      bulk = null;
      controller?.dispose();
      controller = null;
      section.remove();
    },
  };
}

export function createBasesView(): BasaltView {
  let handle: NativeBasesViewHandle | null = null;
  let currentCtx: ViewMountContext | null = null;
  let disposed = false;

  return {
    type: "base",
    mount(containerEl: HTMLElement, ctx: ViewMountContext): void {
      if (disposed) return;
      currentCtx = ctx;
      handle = mountBasesView(containerEl, {
        tab: tabFromLeafState(ctx.leaf, ctx.leaf.state),
      });
    },
    updateState(state: unknown, _meta?: ViewStateUpdateMeta): void {
      if (disposed || !currentCtx || !handle) return;
      handle.updateTab(tabFromLeafState(currentCtx.leaf, state));
    },
    getViewState(): unknown {
      return handle?.getViewState() ?? currentCtx?.leaf.getViewState();
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      handle?.destroy();
      handle = null;
      currentCtx = null;
    },
  };
}
