import { useId, useMemo, useState } from "react";
import { basename } from "@workspace/utils";
import { Icon } from "@workspace/ui/components/icons";
import { Button } from "@workspace/ui/components/ui/button";
import { Input } from "@workspace/ui/components/ui/input";
import { Select } from "@workspace/ui/components/ui/select";
import { TASK_SIGNIFIER_SCHEMA } from "../../../../../../../packages/editor/src/input/task-signifier-schema";
import {
  propertyRefusalReason,
  type PropertyApplyArgs,
  type PropertyApplyRefusalCode,
  type PropertyApplyResult,
  type PropertyEdit,
  type ValueOptionsRequest,
} from "../hooks/usePropertyEditor";
import {
  isMutableProperty,
  parsePropertyInput,
  resolvePropertyType,
} from "../lib/formatCell";
import { pathFromRowId, rowKey as rowKeyOf } from "../lib/rowIdentity";
import { isEditableNotePath } from "../lib/table";
import type { ValueOptions } from "../lib/valueOptions";
import { useVaultTagSuggestions } from "../hooks/useVaultTagSuggestions";
import type { BaseCellValue, BaseColumn, BaseRow } from "../types";

export type BulkEditOpKind = "set" | "add" | "remove" | "shiftDue" | "clear";

export interface BulkEditBarProps {
  selectedRowKeys: readonly string[];
  rows: readonly BaseRow[];
  columns: readonly BaseColumn[];
  disabled?: boolean;
  apply: (args: PropertyApplyArgs) => Promise<PropertyApplyResult>;
  optionsFor: (request: ValueOptionsRequest) => ValueOptions;
  onClearSelection: () => void;
  onNotice?: (message: string | null) => void;
}

interface BulkRefusal {
  rowKey: string;
  code: PropertyApplyRefusalCode;
  message: string;
}

interface BulkReport {
  appliedCount: number;
  totalCount: number;
  refused: readonly BulkRefusal[];
}

const DONE_STATUS =
  TASK_SIGNIFIER_SCHEMA.statuses.find((row) => row.style === "done")?.name ??
  "done";

function rowLabel(key: string): string {
  const path = pathFromRowId(key);
  const line = pathFromRowId(key) !== key ? key.slice(path.length + 1) : "";
  return line ? `${basename(path)}:${line}` : basename(path);
}

function summaryFor(
  applied: number,
  total: number,
  refused: readonly BulkRefusal[],
): string {
  if (refused.length === 0) {
    return `Applied to ${applied} row${applied === 1 ? "" : "s"}.`;
  }
  const reasons = [...new Set(refused.map((entry) => propertyRefusalReason(entry.code)))].join(", ");
  const counts =
    applied > 0
      ? `Applied to ${applied} of ${total} rows; ${refused.length} skipped`
      : `No rows updated; ${refused.length} skipped`;
  return `${counts} (${reasons}).`;
}

function shiftedDateValue(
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

function BarSelect({
  ariaLabel,
  value,
  placeholder,
  triggerClassName,
  onChange,
  children,
}: {
  ariaLabel: string;
  value: string | null;
  placeholder?: string;
  triggerClassName: string;
  onChange: (next: string) => void;
  children: React.ReactNode;
}) {
  return (
    <Select.Root
      value={value}
      onValueChange={(next) => {
        if (typeof next === "string") onChange(next);
      }}
    >
      <Select.Trigger aria-label={ariaLabel} className={triggerClassName}>
        <Select.Value placeholder={placeholder} />
        <Select.Icon />
      </Select.Trigger>
      <Select.Content>
        <Select.List>{children}</Select.List>
      </Select.Content>
    </Select.Root>
  );
}

function BarItem({ value, label }: { value: string; label: string }) {
  return (
    <Select.Item value={value}>
      <Select.ItemText>{label}</Select.ItemText>
    </Select.Item>
  );
}

/** Multi-select batch property editor across Table, Cards, and List layouts. */
export function BulkEditBar({
  selectedRowKeys,
  rows,
  columns,
  disabled = false,
  apply,
  optionsFor,
  onClearSelection,
  onNotice,
}: BulkEditBarProps) {
  const mutableColumns = useMemo(
    () => columns.filter((col) => isMutableProperty(col.id)),
    [columns],
  );
  const eligibleKeys = useMemo(
    () =>
      [...new Set(selectedRowKeys)].filter((key) =>
        isEditableNotePath(pathFromRowId(key)),
      ),
    [selectedRowKeys],
  );

  const [propertyId, setPropertyId] = useState<string>(() => mutableColumns[0]?.id ?? "");
  const [opKind, setOpKind] = useState<BulkEditOpKind>("set");
  const [valueDraft, setValueDraft] = useState("");
  const [daysDraft, setDaysDraft] = useState("1");
  const [report, setReport] = useState<BulkReport | null>(null);
  const [applying, setApplying] = useState(false);
  const datalistId = useId();

  const activeCol =
    mutableColumns.find((col) => col.id === propertyId) ?? mutableColumns[0];
  const activeColId = activeCol?.id ?? "";
  const contextRowKey =
    eligibleKeys.find((key) => {
      const row = rows.find((candidate) => rowKeyOf(candidate) === key);
      return row ? rowKeyOf(row) !== row.path : pathFromRowId(key) !== key;
    }) ??
    eligibleKeys[0] ??
    "";
  const isTagProperty = activeColId === "file.tags" || activeColId === "tags";
  const vaultTags = useVaultTagSuggestions(isTagProperty, valueDraft);

  const valueOptions = optionsFor({
    propertyId: activeColId,
    rowKey: contextRowKey || undefined,
    ...(isTagProperty ? { vaultTags } : {}),
  });

  if (eligibleKeys.length === 0 || !activeCol) {
    return null;
  }

  const propType = resolvePropertyType(activeCol.kind);
  const isListProp = propType === "list" || valueOptions.editorKind === "list";
  const isDateProp = propType === "date" || propType === "datetime";
  const effectiveOp: BulkEditOpKind =
    (opKind === "add" || opKind === "remove") && !isListProp
      ? "set"
      : opKind === "shiftDue" && !isDateProp
        ? "set"
        : opKind;

  const runApply = async (
    calls: PropertyApplyArgs[],
  ): Promise<{ appliedKeys: string[]; refused: BulkRefusal[] } | undefined> => {
    if (applying) return undefined;
    setApplying(true);
    const appliedKeys: string[] = [];
    const refused: BulkRefusal[] = [];
    try {
      for (const call of calls) {
        try {
          const result = await apply(call);
          appliedKeys.push(...result.applied);
          refused.push(...result.rejected);
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          for (const key of call.rowKeys)
            refused.push({ rowKey: key, code: "transport", message });
        }
      }
    } finally {
      setApplying(false);
    }
    return { appliedKeys, refused };
  };

  const complete = (
    outcome: { appliedKeys: string[]; refused: BulkRefusal[] } | undefined,
    preRefused: readonly BulkRefusal[] = [],
  ) => {
    if (!outcome) return;
    const refused = [...preRefused, ...outcome.refused];
    const appliedCount = outcome.appliedKeys.length;
    setReport({ appliedCount, totalCount: eligibleKeys.length, refused });
    onNotice?.(summaryFor(appliedCount, eligibleKeys.length, refused));
    if (refused.length === 0 && appliedCount === eligibleKeys.length && eligibleKeys.length > 0)
      onClearSelection();
  };

  const handleMarkDone = async () => {
    const outcome = await runApply([
      {
        propertyId: "status",
        rowKeys: eligibleKeys,
        edit: { kind: "set", value: { type: "text", value: DONE_STATUS } },
      },
    ]);
    complete(outcome);
  };

  const handleShiftDue = async () => {
    const days = Number.parseInt(daysDraft.trim(), 10);
    if (!Number.isFinite(days)) return;
    const preRefused: BulkRefusal[] = [];
    const refuseKey = (key: string, code: PropertyApplyRefusalCode, message: string) =>
      preRefused.push({ rowKey: key, code, message });
    const groups = new Map<
      string,
      { value: BaseCellValue; rowKeys: string[] }
    >();
    for (const key of eligibleKeys) {
      const row = rows.find((candidate) => rowKeyOf(candidate) === key);
      if (!row) {
        refuseKey(key, "unknown-row", `${rowLabel(key)} is no longer in the current rows.`);
        continue;
      }
      const shifted = shiftedDateValue(row.cells[activeColId], days);
      if (!shifted) {
        refuseKey(key, "no-due-date", `${rowLabel(key)} has no due date to shift.`);
        continue;
      }
      const groupKey = JSON.stringify(shifted);
      const group = groups.get(groupKey) ?? { value: shifted, rowKeys: [] };
      group.rowKeys.push(key);
      groups.set(groupKey, group);
    }
    const calls = [...groups.values()].map((group) => ({
      propertyId: activeColId,
      rowKeys: group.rowKeys,
      edit: { kind: "set", value: group.value } as PropertyEdit,
    }));
    const outcome = await runApply(calls);
    complete(outcome, preRefused);
  };

  const handleApply = async () => {
    if (effectiveOp === "shiftDue") {
      await handleShiftDue();
      return;
    }
    let edit: PropertyEdit;
    if (effectiveOp === "clear") {
      edit = { kind: "clear" };
    } else if (effectiveOp === "add" || effectiveOp === "remove") {
      edit = {
        kind: effectiveOp,
        value: { type: "text", value: valueDraft.trim().replace(/^#/, "") },
      };
    } else {
      edit = { kind: "set", value: parsePropertyInput(propType, valueDraft) };
    }
    const outcome = await runApply([
      { propertyId: activeColId, rowKeys: eligibleKeys, edit },
    ]);
    complete(outcome);
  };

  const needsValue =
    effectiveOp === "set" || effectiveOp === "add" || effectiveOp === "remove";
  const canApply =
    !disabled &&
    !applying &&
    (effectiveOp === "clear" ||
      (effectiveOp === "shiftDue" &&
        Number.isFinite(Number.parseInt(daysDraft.trim(), 10))) ||
      (needsValue && valueDraft.trim() !== ""));
  const isSelectValue =
    effectiveOp === "set" && valueOptions.editorKind === "select";
  const suggestions = isSelectValue ? [] : valueOptions.values;
  const inputType =
    (
      { number: "number", date: "date", datetime: "datetime-local" } as Record<
        string,
        string
      >
    )[propType] ?? "text";
  const valuePlaceholder =
    propType === "checkbox"
      ? "true / false"
      : propType === "date"
        ? "YYYY-MM-DD"
        : propType === "datetime"
          ? "YYYY-MM-DD HH:mm"
          : "Value…";

  return (
    <section
      aria-label="Bulk property edit"
      className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-3 py-1.5"
    >
      <span className="sat-type-label tabular-nums text-[var(--sat-text-primary)]">
        {eligibleKeys.length} selected
      </span>

      <BarSelect
        ariaLabel="Bulk edit property"
        value={activeCol.id}
        triggerClassName="h-7 w-40 bg-[var(--sat-surface-3)] sat-type-compact"
        onChange={setPropertyId}
      >
        {mutableColumns.map((col) => (
          <BarItem key={col.id} value={col.id} label={col.name} />
        ))}
      </BarSelect>

      <BarSelect
        ariaLabel="Bulk edit operation"
        value={effectiveOp}
        triggerClassName="h-7 w-36 bg-[var(--sat-surface-3)] sat-type-compact"
        onChange={(next) => setOpKind(next as BulkEditOpKind)}
      >
        <BarItem value="set" label="Set" />
        {isListProp && <BarItem value="add" label="Add item" />}
        {isListProp && <BarItem value="remove" label="Remove item" />}
        {isDateProp && <BarItem value="shiftDue" label="Shift due date" />}
        <BarItem value="clear" label="Clear" />
      </BarSelect>

      {effectiveOp === "shiftDue" && (
        <Input
          type="number"
          value={daysDraft}
          onChange={(event) => setDaysDraft(event.target.value)}
          aria-label="Bulk edit days"
          className="h-7 w-20 px-2 sat-type-compact tabular-nums"
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void handleApply();
            }
          }}
        />
      )}

      {isSelectValue && (
        <BarSelect
          ariaLabel="Bulk edit value"
          value={valueDraft || null}
          placeholder={activeCol.name}
          triggerClassName="h-7 w-44 bg-[var(--sat-surface-3)] sat-type-compact"
          onChange={setValueDraft}
        >
          {valueOptions.values.map((option) => (
            <BarItem
              key={option.value}
              value={option.value}
              label={option.label}
            />
          ))}
        </BarSelect>
      )}

      {effectiveOp !== "clear" &&
        effectiveOp !== "shiftDue" &&
        !isSelectValue && (
          <>
            <Input
              type={inputType}
              step={propType === "number" ? "any" : undefined}
              list={suggestions.length > 0 ? datalistId : undefined}
              value={valueDraft}
              onChange={(event) => setValueDraft(event.target.value)}
              placeholder={valuePlaceholder}
              aria-label="Bulk edit value"
              className="h-7 w-44 px-2 sat-type-compact"
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void handleApply();
                }
              }}
            />
            {suggestions.length > 0 && (
              <datalist id={datalistId}>
                {suggestions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </datalist>
            )}
          </>
        )}

      <Button
        type="button"
        variant="default"
        size="xs"
        disabled={!canApply}
        onClick={() => void handleApply()}
      >
        Apply
      </Button>

      <Button
        type="button"
        variant="secondary"
        size="xs"
        disabled={disabled || applying}
        onClick={() => void handleMarkDone()}
      >
        Mark done
      </Button>

      <Button
        type="button"
        variant="ghost"
        size="xs"
        onClick={onClearSelection}
        aria-label="Clear bulk selection"
        className="ml-auto text-[var(--sat-text-muted)]"
      >
        <Icon name="x" size={12} />
        Clear
      </Button>

      {report && (
        <output
          aria-label="Bulk edit result"
          className="flex w-full flex-wrap items-center gap-x-3 gap-y-0.5 sat-type-compact"
        >
          <span
            className={
              report.refused.length > 0
                ? "text-[var(--sat-state-warning)]"
                : "text-[var(--sat-text-secondary)]"
            }
          >
            {summaryFor(
              report.appliedCount,
              report.totalCount,
              report.refused,
            )}
          </span>
          {report.refused.map((entry) => (
            <span
              key={entry.rowKey}
              className="text-[var(--sat-state-warning)]"
            >
              {rowLabel(entry.rowKey)}: {entry.message}
            </span>
          ))}
        </output>
      )}
    </section>
  );
}
