import type { ReactNode } from "react";
import type { IconName } from "@workspace/ui/components/icons";
import type {
  BaseColumn as GeneratedBaseColumn,
  BaseConfigPatch as GeneratedBaseConfigPatch,
  BaseGroup as GeneratedBaseGroup,
  BaseResult as GeneratedBaseResult,
  BaseRow as GeneratedBaseRow,
  BaseRowError as GeneratedBaseRowError,
  ColumnKind as GeneratedColumnKind,
  PropertyDescriptor as GeneratedPropertyDescriptor,
  PropertyGroup as GeneratedPropertyGroup,
  TypedValue,
} from "@workspace/platform";

export type BaseColumn = GeneratedBaseColumn;
export type BaseCellValue = TypedValue;
export type BaseGroup = GeneratedBaseGroup;
export type BaseRow = GeneratedBaseRow;
export type BaseRowError = GeneratedBaseRowError;
export type ColumnKind = GeneratedColumnKind;
export type PropertyDescriptor = GeneratedPropertyDescriptor;
export type PropertyGroup = GeneratedPropertyGroup;
export type BaseResult = GeneratedBaseResult & {
  offset?: number;
  global_filters?: unknown;
  formulas?: Record<string, string>;
};

/**
 * Extended config patch matching `crates/basalt-bases/src/config.rs::BaseConfigPatch`
 * (includes #325 fields ahead of ts-rs regeneration).
 */
export type ExtendedBaseConfigPatch = GeneratedBaseConfigPatch & {
  global_filters?: unknown;
  view_type?: string;
  view_data?: unknown;
  formulas?: unknown;
  properties?: unknown;
  duplicate_view?: unknown;
  reorder_views?: string[];
};

export type BaseLayoutId = "cards" | "table" | "list" | "kanban";

export type BaseLayoutOptionKind =
  | "select"
  | "number"
  | "property"
  | "toggle";

export interface BaseLayoutOptionField {
  key: string;
  label: string;
  kind: BaseLayoutOptionKind;
  options?: ReadonlyArray<{ value: string; label: string; icon?: IconName }>;
  folderOnly?: boolean;
  min?: number;
  max?: number;
  step?: number;
  placeholder?: string;
}

/** Declarative `base layout definition` seam for layout switching, options, & rendering. */
export interface BaseLayoutDefinition<TRenderContext = unknown> {
  id: BaseLayoutId;
  label: string;
  icon: IconName;
  getViewOptions: () => readonly BaseLayoutOptionField[];
  render?: (context: TRenderContext) => ReactNode;
}

/** Unified `(source, thisPath, saveTarget)` controller input for `.base`, `folder://`, and future embeds. */
export interface BaseControllerSource {
  source: string;
  thisPath?: string;
  saveTarget?: string;
}

export type FilterConjunction = "and" | "or" | "not";

export interface FilterRuleNode {
  id: string;
  kind: "rule";
  property: string;
  operator: string;
  value: string;
}

export interface FilterExprNode {
  id: string;
  kind: "expr";
  expression: string;
}

export interface FilterGroupNode {
  id: string;
  kind: "group";
  conjunction: FilterConjunction;
  items: FilterNode[];
}

export type FilterNode = FilterRuleNode | FilterExprNode | FilterGroupNode;

export interface SaveBaseResult {
  path: string;
  saved: boolean;
}

/** Opaque leaf state persisted through `viewStateRegistry`, not localStorage. */
export interface BaseViewState {
  type: "base";
  view?: string;
  page: number;
}
