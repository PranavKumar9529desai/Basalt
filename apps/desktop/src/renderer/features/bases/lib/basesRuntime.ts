import type {
  BaseCellValue,
  BaseResult,
  ColumnKind,
  ExtendedBaseConfigPatch,
  FilterGroupNode,
} from "../types";
import { orderColumnsByIds } from "./columnDrag";
import {
  formatCell,
  parsePropertyInput,
  resolvePropertyType,
  type PropertyTypeId,
} from "./formatCell";
import { patchViewField } from "./patchCore";
import {
  identityTitle,
  lineFromRowId,
  pathForRowKey,
  pathFromRowId,
  rowKey,
} from "./rowIdentity";
import {
  buildRowKeyIndex,
  flatToVisualIndex,
  groupSegments,
  remapFlatIndexByRowKey,
  segmentsFromLoadedRows,
  visualCountForSegments,
  visualSlotAt,
} from "./sparseIndexSpace";
import {
  createBasesTableCore,
  type BasesTableCore,
  type FilterOperatorOption,
} from "./tableCore";

export interface BasesPatchPort {
  patchBase(
    path: string,
    view: string | undefined,
    patch: ExtendedBaseConfigPatch,
    expectedRev?: string | null,
  ): Promise<unknown>;
}

export interface BasesRuntimeOptions {
  result?: BaseResult | null;
  view?: string;
  patchPort?: BasesPatchPort;
}

/**
 * Vault-scoped pure bases controller. Table/filter semantics come from the
 * canonical pure core; persistence is an injected port so this module stays
 * boot-safe and host-free.
 */
export class BasesRuntimeController {
  readonly core: BasesTableCore;
  private readonly patchPort: BasesPatchPort | undefined;
  private result: BaseResult | null;
  private view: string | undefined;
  private filter: FilterGroupNode;
  private disposed = false;

  constructor(options: BasesRuntimeOptions = {}) {
    this.core = createBasesTableCore();
    this.patchPort = options.patchPort;
    this.view = options.view;
    this.result = options.result ?? null;
    this.filter = this.core.parseFilterValue(null);
  }

  private get active(): boolean {
    return !this.disposed;
  }

  getResult(): BaseResult | null {
    return this.result;
  }

  setResult(result: BaseResult | null): void {
    if (!this.active) return;
    this.result = result;
    if (result?.global_filters !== undefined) {
      this.filter = this.core.parseFilterValue(result.global_filters);
    }
  }

  getView(): string | undefined {
    return this.view;
  }

  setView(view: string | undefined): void {
    if (!this.active) return;
    this.view = view;
  }

  getFilter(): FilterGroupNode {
    return this.filter;
  }

  setFilter(filter: FilterGroupNode): void {
    if (!this.active) return;
    this.filter = filter;
  }

  parseFilter(raw: unknown): FilterGroupNode {
    return this.core.parseFilterValue(raw);
  }

  serializeFilter(group: FilterGroupNode = this.filter): unknown {
    return this.core.serializeFilterGroup(group);
  }

  validateExpression(expression: string): string | null {
    return this.core.validateFilterExpression(expression);
  }

  operatorsForKind(
    property: string,
    kind?: string,
  ): readonly FilterOperatorOption[] {
    return this.core.operatorsForKind(property, kind);
  }

  compileFilterRule(
    property: string,
    operator: string,
    value: string,
  ): string {
    return this.core.compileFilterRule(property, operator, value);
  }

  formatPropertyLabel(id: string): string {
    return this.core.formatPropertyLabel(id, this.result);
  }

  propertyDescriptor(id: string) {
    return this.core.propertyDescriptor(this.result, id);
  }

  propertyKind(id: string): ColumnKind | undefined {
    return this.core.propertyKind(this.result, id);
  }

  availableProperties(): string[] {
    return this.core.collectAvailableProperties(this.result);
  }

  orderedColumns(previewIds?: readonly string[] | null) {
    const columns = this.result?.columns ?? [];
    return orderColumnsByIds(columns, previewIds);
  }

  segmentsFromResult() {
    if (!this.result) return [];
    const total = this.result.rows.length;
    const fromCounts = groupSegments(this.result.groups ?? [], total);
    return (
      fromCounts ?? segmentsFromLoadedRows(this.result.rows, this.result.groups ?? [])
    );
  }

  visualCount(includeEmptyHeaders = true): number {
    return visualCountForSegments(
      this.segmentsFromResult(),
      includeEmptyHeaders,
    );
  }

  visualSlotAt(visualIndex: number, includeEmptyHeaders = true) {
    return visualSlotAt(
      visualIndex,
      this.segmentsFromResult(),
      includeEmptyHeaders,
    );
  }

  flatToVisualIndex(
    flatIndex: number,
    includeEmptyHeaders = true,
  ): number | undefined {
    return flatToVisualIndex(
      flatIndex,
      this.segmentsFromResult(),
      includeEmptyHeaders,
    );
  }

  buildRowIndex(): Map<string, number> {
    return buildRowKeyIndex(this.result?.rows ?? []);
  }

  remapRowIndex(
    previousRows: readonly (BaseResult["rows"][number] | undefined)[],
    nextIndex: ReadonlyMap<string, number>,
    flatIndex: number,
  ): number | null | undefined {
    return remapFlatIndexByRowKey(previousRows, nextIndex, flatIndex);
  }

  formatCellValue(value: BaseCellValue | undefined): string {
    return formatCell(value);
  }

  resolvePropertyType(value?: BaseCellValue): PropertyTypeId {
    return resolvePropertyType("text", value);
  }

  parseCellInput(propertyType: PropertyTypeId, raw: string): BaseCellValue {
    return parsePropertyInput(propertyType, raw);
  }

  rowKey(row: Pick<BaseResult["rows"][number], "path" | "row_id">): string {
    return rowKey(row);
  }

  pathFromRowId(rowId: string): string {
    return pathFromRowId(rowId);
  }

  lineFromRowId(row: Pick<BaseResult["rows"][number], "path" | "row_id">) {
    return lineFromRowId(row);
  }

  pathForRowKey(
    rows: readonly Pick<BaseResult["rows"][number], "path" | "row_id">[],
    key: string,
  ): string {
    return pathForRowKey(rows, key);
  }

  identityTitle(
    row: BaseResult["rows"][number],
    identityProperty: string,
  ): string | undefined {
    return identityTitle(row, identityProperty);
  }

  patchViewField(
    patch: ExtendedBaseConfigPatch,
    view = this.view,
  ): string | undefined {
    return patchViewField(patch, view);
  }

  /**
   * Apply a config patch through the injected host port. Returns `undefined`
   * when no port was supplied (preview/offline use); stale completions after
   * reset/dispose are ignored.
   */
  async patch(
    path: string,
    patch: ExtendedBaseConfigPatch,
    expectedRev?: string | null,
  ): Promise<unknown> {
    if (!this.active || !this.patchPort) return undefined;
    const targetView = patchViewField(patch, this.view);
    const result = await this.patchPort.patchBase(
      path,
      targetView,
      patch,
      expectedRev,
    );
    if (!this.active) return undefined;
    if (patch.view !== undefined) this.view = patch.view;
    else if (patch.delete_view !== undefined) this.view = undefined;
    return result;
  }

  reset(): void {
    if (!this.active) return;
    this.result = null;
    this.view = undefined;
    this.filter = this.core.parseFilterValue(null);
    this.core.resetNodeIds();
  }

  dispose(): void {
    if (!this.active) return;
    this.disposed = true;
    this.result = null;
    this.view = undefined;
    this.filter = {
      id: "disposed",
      kind: "group",
      conjunction: "and",
      items: [],
    };
  }
}

export function createBasesRuntimeController(
  options?: BasesRuntimeOptions,
): BasesRuntimeController {
  return new BasesRuntimeController(options);
}
