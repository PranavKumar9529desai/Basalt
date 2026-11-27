import type {
  BaseColumn as GeneratedBaseColumn,
  BaseGroup as GeneratedBaseGroup,
  BaseResult as GeneratedBaseResult,
  BaseRow as GeneratedBaseRow,
  BaseRowError as GeneratedBaseRowError,
  TypedValue,
} from "@workspace/platform";

export type BaseColumn = GeneratedBaseColumn;
export type BaseCellValue = TypedValue;
export type BaseGroup = GeneratedBaseGroup;
export type BaseRow = GeneratedBaseRow;
export type BaseRowError = GeneratedBaseRowError;
export type BaseResult = GeneratedBaseResult;

/** Opaque leaf state persisted through `viewStateRegistry`, not localStorage. */
export interface BaseViewState {
  type: "base";
  view?: string;
  page: number;
}
