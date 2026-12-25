import { basename } from "@workspace/utils";
import { TASK_SIGNIFIER_SCHEMA } from "@workspace/editor/task-signifier-schema";
import {
  propertyRefusalReason,
  type PropertyApplyRefusalCode,
} from "./propertyRefusal";
import { pathFromRowId } from "./rowIdentity";
import type { BaseCellValue } from "../types";

export type BulkEditOpKind = "set" | "add" | "remove" | "shiftDue" | "clear";

export interface BulkRefusal {
  rowKey: string;
  code: PropertyApplyRefusalCode;
  message: string;
}

export interface BulkReport {
  appliedCount: number;
  totalCount: number;
  refused: readonly BulkRefusal[];
}

export const DONE_STATUS =
  TASK_SIGNIFIER_SCHEMA.statuses.find((row) => row.style === "done")?.name ??
  "done";

export function rowLabel(key: string): string {
  const path = pathFromRowId(key);
  const line = pathFromRowId(key) !== key ? key.slice(path.length + 1) : "";
  return line ? `${basename(path)}:${line}` : basename(path);
}

export function summaryFor(
  applied: number,
  total: number,
  refused: readonly BulkRefusal[],
): string {
  if (refused.length === 0) {
    return `Applied to ${applied} row${applied === 1 ? "" : "s"}.`;
  }
  const reasons = [
    ...new Set(refused.map((entry) => propertyRefusalReason(entry.code))),
  ].join(", ");
  const counts =
    applied > 0
      ? `Applied to ${applied} of ${total} rows; ${refused.length} skipped`
      : `No rows updated; ${refused.length} skipped`;
  return `${counts} (${reasons}).`;
}

export function shiftedDateValue(
  cell: BaseCellValue | undefined,
  days: number,
): BaseCellValue | null {
  if (!cell || (cell.type !== "date" && cell.type !== "datetime")) return null;
  const match =
    /^(\d{4})-(\d{2})-(\d{2})(?:([T ])(\d{2}:\d{2}(?::\d{2})?))?$/.exec(
      cell.value.trim(),
    );
  if (!match) return null;
  const shifted = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days),
  );
  if (Number.isNaN(shifted.getTime())) return null;
  const datePart = shifted.toISOString().slice(0, 10);
  if (cell.type === "date") return { type: "date", value: datePart };
  const separator = match[4] ?? "T";
  const timePart = match[5] ?? "00:00";
  return { type: "datetime", value: `${datePart}${separator}${timePart}` };
}
