/**
 * Shared Bases property editor contracts (ADR-0151): request/result shapes
 * consumed by the controller, native cells, bulk edits, and tests.
 */
import type {
  MutateBasePropertiesResult,
  NotePropertyMutation,
} from "./commands";
import type { PropertyApplyRefusalCode } from "./propertyRefusal";
import type { DeriveValueOptionsArgs, ValueOptions } from "./valueOptions";
import type { BaseCellValue, BaseRow } from "../types";

export interface PropertyEditorOptions {
  container?: HTMLElement | null;
  getContainer?: () => HTMLElement | null;
  rows?: readonly BaseRow[];
  /** Catalog-editable property ids; when present, edits outside this set are refused. */
  editablePropertyIds?: ReadonlySet<string>;
  onRefresh?: () => Promise<void>;
  onNotice?: (message: string | null) => void;
  onChange?: () => void;
}

export type PropertyEdit =
  | { kind: "set"; value: BaseCellValue }
  | { kind: "add"; value: BaseCellValue }
  | { kind: "remove"; value: BaseCellValue }
  | { kind: "clear" };

export interface PropertyApplyArgs {
  propertyId: string;
  rowKeys: readonly string[];
  edit: PropertyEdit;
}

export interface PropertyRowEdit {
  rowKey: string;
  edit: PropertyEdit;
}

export interface PropertyApplyPerRowArgs {
  propertyId: string;
  edits: readonly PropertyRowEdit[];
}

export type PropertyApplyRequest = PropertyApplyArgs | PropertyApplyPerRowArgs;

export interface PropertyApplyRefusal {
  rowKey: string;
  code: PropertyApplyRefusalCode;
  message: string;
}

export interface PropertyApplyResult {
  applied: readonly string[];
  rejected: readonly PropertyApplyRefusal[];
}

export type ValueOptionsRequest = Omit<DeriveValueOptionsArgs, "rows">;

export interface PropertyEditorActions {
  options: (request: ValueOptionsRequest) => ValueOptions;
  apply: (args: PropertyApplyRequest) => Promise<PropertyApplyResult>;
  mutate: (
    mutations: NotePropertyMutation[],
  ) => Promise<MutateBasePropertiesResult | null>;
  undo: () => Promise<boolean>;
  redo: () => Promise<boolean>;
  canUndo: boolean;
  canRedo: boolean;
  isMutating: boolean;
  resetHistory: () => void;
}

export interface PropertyEditorController extends PropertyEditorActions {
  updateContext(next: {
    rows?: readonly BaseRow[];
    editablePropertyIds?: ReadonlySet<string>;
    container?: HTMLElement | null;
  }): void;
  dispose(): void;
}

