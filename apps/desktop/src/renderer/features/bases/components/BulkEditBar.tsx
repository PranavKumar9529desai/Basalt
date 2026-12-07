import { useMemo, useState } from "react";
import { Icon } from "@workspace/ui/components/icons";
import { Button } from "@workspace/ui/components/ui/button";
import { Input } from "@workspace/ui/components/ui/input";
import { Select } from "@workspace/ui/components/ui/select";
import type { NotePropertyMutation, PropertyMutationOp } from "../lib/commands";
import {
  isMutableProperty,
  parsePropertyInput,
  resolvePropertyType,
} from "../lib/formatCell";
import { isEditableNotePath } from "../lib/table";
import type { BaseColumn } from "../types";

export type BulkEditOpKind = "set" | "listAdd" | "listRemove" | "clear";

export interface BulkEditBarProps {
  selectedPaths: readonly string[];
  columns: readonly BaseColumn[];
  disabled?: boolean;
  onApply: (mutations: NotePropertyMutation[]) => Promise<void>;
  onClearSelection: () => void;
}

/** Multi-select batch property editor across Table, Cards, and List layouts. */
export function BulkEditBar({
  selectedPaths,
  columns,
  disabled = false,
  onApply,
  onClearSelection,
}: BulkEditBarProps) {
  const mutableColumns = useMemo(
    () => columns.filter((col) => isMutableProperty(col.id)),
    [columns],
  );
  const editableNotePaths = useMemo(
    () => selectedPaths.filter((path) => isEditableNotePath(path)),
    [selectedPaths],
  );

  const [propertyId, setPropertyId] = useState<string>(
    () => mutableColumns[0]?.id ?? "",
  );
  const [opKind, setOpKind] = useState<BulkEditOpKind>("set");
  const [valueDraft, setValueDraft] = useState("");

  if (editableNotePaths.length === 0 || mutableColumns.length === 0) {
    return null;
  }

  const activeCol =
    mutableColumns.find((col) => col.id === propertyId) ?? mutableColumns[0]!;
  const propType = resolvePropertyType(activeCol.kind);
  const isListProp = propType === "list";
  const effectiveOp: BulkEditOpKind =
    !isListProp && (opKind === "listAdd" || opKind === "listRemove")
      ? "set"
      : opKind;

  const handleApply = () => {
    let op: PropertyMutationOp;
    if (effectiveOp === "clear") {
      op = { op: "clear" };
    } else if (effectiveOp === "listAdd") {
      op = {
        op: "listAdd",
        item: { type: "text", value: valueDraft.trim().replace(/^#/, "") },
      };
    } else if (effectiveOp === "listRemove") {
      op = {
        op: "listRemove",
        item: { type: "text", value: valueDraft.trim().replace(/^#/, "") },
      };
    } else {
      op = { op: "set", value: parsePropertyInput(propType, valueDraft) };
    }

    const mutations: NotePropertyMutation[] = editableNotePaths.map((path) => ({
      path,
      property: activeCol.id,
      op,
    }));
    void onApply(mutations);
  };

  return (
    <section
      aria-label="Bulk property edit"
      className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-3 py-1.5"
    >
      <span className="sat-type-label tabular-nums text-[var(--sat-text-primary)]">
        {editableNotePaths.length} selected
      </span>

      <Select.Root
        value={activeCol.id}
        onValueChange={(next) => {
          if (typeof next === "string") setPropertyId(next);
        }}
      >
        <Select.Trigger
          aria-label="Bulk edit property"
          className="h-7 w-40 bg-[var(--sat-surface-3)] sat-type-compact"
        >
          <Select.Value />
          <Select.Icon />
        </Select.Trigger>
        <Select.Content>
          <Select.List>
            {mutableColumns.map((col) => (
              <Select.Item key={col.id} value={col.id}>
                <Select.ItemText>{col.name}</Select.ItemText>
              </Select.Item>
            ))}
          </Select.List>
        </Select.Content>
      </Select.Root>

      <Select.Root
        value={effectiveOp}
        onValueChange={(next) => {
          if (typeof next === "string") setOpKind(next as BulkEditOpKind);
        }}
      >
        <Select.Trigger
          aria-label="Bulk edit operation"
          className="h-7 w-28 bg-[var(--sat-surface-3)] sat-type-compact"
        >
          <Select.Value />
          <Select.Icon />
        </Select.Trigger>
        <Select.Content>
          <Select.List>
            <Select.Item value="set">
              <Select.ItemText>Set</Select.ItemText>
            </Select.Item>
            {isListProp && (
              <Select.Item value="listAdd">
                <Select.ItemText>Append</Select.ItemText>
              </Select.Item>
            )}
            {isListProp && (
              <Select.Item value="listRemove">
                <Select.ItemText>Remove</Select.ItemText>
              </Select.Item>
            )}
            <Select.Item value="clear">
              <Select.ItemText>Clear</Select.ItemText>
            </Select.Item>
          </Select.List>
        </Select.Content>
      </Select.Root>

      {effectiveOp !== "clear" && (
        <Input
          value={valueDraft}
          onChange={(event) => setValueDraft(event.target.value)}
          placeholder={
            propType === "checkbox"
              ? "true / false"
              : propType === "date"
                ? "YYYY-MM-DD"
                : "Value…"
          }
          aria-label="Bulk edit value"
          className="h-7 w-44 px-2 sat-type-compact"
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              handleApply();
            }
          }}
        />
      )}

      <Button
        type="button"
        variant="default"
        size="xs"
        disabled={
          disabled ||
          ((effectiveOp === "listAdd" || effectiveOp === "listRemove") &&
            valueDraft.trim() === "")
        }
        onClick={handleApply}
      >
        Apply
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
    </section>
  );
}
