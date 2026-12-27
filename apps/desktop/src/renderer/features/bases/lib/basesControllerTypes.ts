/**
 * Shared Bases view-controller contracts (ADR-0151): state snapshot and
 * action surface consumed by the native view composition and tests.
 */
import type { NativeTableRowHeight } from "../components/native/tableGridRow";
import type { BaseSort } from "../components/ListBody.helpers";
import type { PropertyEditorActions } from "./propertyEditorTypes";
import type {
  BaseTableTab,
  EnsureRangeResult,
} from "./baseTableController";
import type {
  BaseCellValue,
  BaseColumn,
  BaseControllerSource,
  BaseLayoutId,
  BaseResult,
  BaseRow,
  ExtendedBaseConfigPatch,
} from "../types";

export type TableRowHeight = NativeTableRowHeight;

export interface BasesControllerOptions {
  tab: BaseTableTab;
  source?: BaseControllerSource;
  getContainer?: () => HTMLElement | null;
  onStateChange?: () => void;
}

export interface BasesControllerState {
  tab: BaseTableTab;
  controllerSource: BaseControllerSource;
  search: string;
  result: BaseResult | null;
  error: string | null;
  loading: boolean;
  showLoadingSkeleton: boolean;
  view: string | undefined;
  visibleRows: BaseRow[];
  sparseRows: readonly (BaseRow | undefined)[];
  displayRows: BaseRow[];
  notice: string | null;
  viewType: BaseLayoutId;
  activeSort: BaseSort[];
  tableSelectedPaths: string[];
  navKey: string;
  columns: BaseColumn[];
  viewData: Record<string, unknown>;
  columnSizes: Record<string, number>;
  gridTemplateColumns: string;
  previewColumnIds: string[] | null;
  groupByProp: string | null;
  imageProperty: string | undefined;
  rowHeight: TableRowHeight;
  propertyEditor: PropertyEditorActions;
}

export interface BasesController {
  getState(): BasesControllerState;
  getViewState(): { type: "base"; view?: string; page: number };
  updateTab(tab: BaseTableTab): void;
  setSearch(next: string): void;
  setView(next: string | undefined): void;
  refresh(): Promise<void>;
  ensureRange(startIndex: number, endIndex: number): Promise<EnsureRangeResult>;
  setNotice(message: string | null): void;
  setLayoutOverride(next: BaseLayoutId | null): void;
  setTableSelectedPaths(
    next: string[] | ((prev: string[]) => string[]),
  ): void;
  patch(change: ExtendedBaseConfigPatch): Promise<void>;
  newItem(): Promise<{ matched: boolean; partial: boolean }>;
  openNote: (
    path: string,
    eventOrMode?: MouseEvent | "current" | "tab" | "split",
  ) => void;
  openRow: (
    row: BaseRow,
    eventOrMode?: MouseEvent | "current" | "tab" | "split",
  ) => void;
  onRowClick: (row: BaseRow, event?: MouseEvent) => void;
  onToggleTableRowSelection: (
    key: string,
    shiftKey: boolean,
    fallbackAnchor?: string | null,
  ) => void;
  onDropToGroup: (rowId: string, groupValue: BaseCellValue | null) => void;
  onSortChange: (nextSort: BaseSort[]) => void;
  onResizeColumn: (columnId: string, width: number, commit?: boolean) => void;
  onPreviewColumnOrder: (ids: string[] | null) => void;
  onReorderColumns: (ids: string[]) => void;
  dispose(): void;
}

