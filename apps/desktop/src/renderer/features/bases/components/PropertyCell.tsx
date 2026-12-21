import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from "react";
import { Icon } from "@workspace/ui/components/icons";
import { Badge } from "@workspace/ui/components/ui/badge";
import { Button, UnstyledButton } from "@workspace/ui/components/ui/button";
import { Checkbox } from "@workspace/ui/components/ui/checkbox";
import { Input } from "@workspace/ui/components/ui/input";
import { cn } from "@workspace/ui/lib/utils";
import type { PropertyMutationOp } from "../lib/commands";
import {
  formatCell,
  listItemsFromCell,
  parsePropertyInput,
  resolvePropertyType,
} from "../lib/formatCell";
import { isEditableNotePath } from "../lib/table";
import { mergeTagOptions, type ValueOptions } from "../lib/valueOptions";
import { useVaultTagSuggestions } from "../hooks/useVaultTagSuggestions";
import { CellEditorFrame, useCellEditorSession } from "./CellEditorSession";
import { DatePresetPopover, isTaskDateField, presetDateValue } from "./DatePresetPopover";
import { PropertyTagEditor } from "./PropertyTagEditor";
import { SuggestionInput } from "./SuggestionInput";
import { PropertySelectEditor } from "./PropertySelectEditor";
import type { BaseCellValue, BaseColumn } from "../types";

export interface PropertyCellProps {
  value: BaseCellValue | undefined;
  column: BaseColumn;
  rowPath: string;
  isFolder?: boolean;
  editable?: boolean;
  editing?: boolean;
  onStartEdit?: () => void;
  onCancelEdit?: () => void;
  onMutate?: (op: PropertyMutationOp) => Promise<void> | void;
  onOpenPath?: (path: string, event?: ReactMouseEvent) => void;
  valueOptions?: ValueOptions;
  onTabMove?: (direction: 1 | -1) => void;
  compact?: boolean;
  className?: string;
}

function toDatetimeLocalValue(raw: string): string {
  if (!raw) return "";
  const match = raw.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/);
  return match ? `${match[1]}T${match[2]}` : raw;
}


/** Shared type-native inline renderer & editor for all 7 `PropertyType`s. */
export function PropertyCell({
  value,
  column,
  rowPath,
  isFolder = false,
  editable,
  editing = false,
  onStartEdit,
  onCancelEdit,
  onMutate,
  onOpenPath,
  valueOptions,
  onTabMove,
  compact = false,
  className,
}: PropertyCellProps) {
  const canEdit =
    (editable ?? (column.editable && isEditableNotePath(rowPath) && !isFolder)) &&
    Boolean(onMutate);
  const propType = resolvePropertyType(column.kind, value);
  const [draft, setDraft] = useState("");
  const [tagDraft, setTagDraft] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const session = useCellEditorSession({
    onMutate,
    onFinish: onCancelEdit,
    onTabMove,
    active: editing,
  });
  const inputRef = useRef<HTMLInputElement>(null);
  const isTagColumn = column.id === "file.tags" || column.id === "tags";
  const vaultTags = useVaultTagSuggestions(
    editing && isTagColumn && propType === "list",
    tagDraft,
  );

  // The draft seeds once when an edit session starts. A refresh that
  // delivers a new cell value mid-session (same editing session, new
  // `value` prop) leaves the typed draft and focus untouched.
  const editSessionRef = useRef(false);
  useEffect(() => {
    if (!editing) {
      editSessionRef.current = false;
      return;
    }
    if (editSessionRef.current) return;
    editSessionRef.current = true;
    setPickerOpen(true);
    if (propType === "datetime") {
      setDraft(toDatetimeLocalValue(formatCell(value)));
    } else if (propType === "link") {
      setDraft(value?.type === "link" ? value.path || value.name : formatCell(value));
    } else {
      setDraft(formatCell(value));
    }
    setTagDraft("");
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [editing, propType, value]);

  if (column.id === "file.name") {
    const label = formatCell(value) || rowPath;
    if (onOpenPath) {
      return (
        <UnstyledButton
          data-property-link={rowPath}
          className={cn(
            "max-w-full truncate text-left sat-type-compact font-medium text-[var(--sat-text-primary)] hover:text-[var(--sat-accent-primary)] hover:underline",
            className,
          )}
          onClick={(event) => {
            event.stopPropagation();
            onOpenPath(rowPath, event);
          }}
        >
          {label}
        </UnstyledButton>
      );
    }
    return <span className={cn("truncate sat-type-compact", className)}>{label}</span>;
  }

  if (propType === "checkbox") {
    const checked = value?.type === "checkbox" ? value.value : false;
    return (
      <div className={cn("flex items-center", className)}>
        <Checkbox.Root
          checked={checked}
          disabled={!canEdit}
          aria-label={column.name}
          onClick={(event) => event.stopPropagation()}
          onCheckedChange={(next) => {
            if (!canEdit || !onMutate) return;
            void onMutate({
              op: "set",
              value: { type: "checkbox", value: next === true },
            });
          }}
        />
      </div>
    );
  }

  if (propType === "list") {
    const items = listItemsFromCell(value);
    const suggestions = mergeTagOptions(vaultTags, valueOptions?.values ?? [], items);
    const badges = items.map((item) => (
      <Badge
        key={item}
        variant="secondary"
        className="gap-1 px-1.5 py-0 sat-type-micro font-normal"
      >
        <span className="max-w-32 truncate">{item}</span>
        {editing && canEdit && onMutate && (
          <UnstyledButton
            aria-label={`Remove ${item}`}
            className="inline-flex items-center text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]"
            onClick={(event) => {
              event.stopPropagation();
              session.add({
                op: "listRemove",
                item: { type: "text", value: item },
              });
            }}
          >
            <Icon name="x" size={10} />
          </UnstyledButton>
        )}
      </Badge>
    ));

    if (editing && canEdit) {
      return (
        <CellEditorFrame session={session}>
          <PropertyTagEditor
            ref={inputRef}
            ariaLabel={"Add to " + column.name}
            items={items}
            suggestions={suggestions.map((option) => option.value)}
            onAdd={(tag) =>
              session.add({ op: "listAdd", item: { type: "text", value: tag } })
            }
            onRemove={(tag) =>
              session.add({ op: "listRemove", item: { type: "text", value: tag } })
            }
            onFinish={() => session.commitAndFinish()}
            onTabMove={(direction) => session.tab(direction)}
            onQueryChange={setTagDraft}
          />
        </CellEditorFrame>
      );
    }

    const display = (
      <div className={cn("flex min-w-0 flex-wrap items-center gap-1", className)}>
        {badges}
        {items.length === 0 &&
          canEdit &&
          !compact && (
            <span className="sat-type-micro text-[var(--sat-text-faint)] opacity-50">—</span>
          )}
      </div>
    );

    if (canEdit && onStartEdit) {
      return (
        <UnstyledButton
          aria-label={`Edit ${column.name}`}
          className="min-w-0 max-w-full text-left"
          onClick={(event) => {
            event.stopPropagation();
            onStartEdit();
          }}
        >
          {display}
        </UnstyledButton>
      );
    }

    return display;
  }

  if (editing && canEdit && onMutate) {
    const setOp = (): PropertyMutationOp => ({
      op: "set",
      value: parsePropertyInput(propType, draft),
    });

    const commitScalar = () => {
      session.commitAndFinish(setOp());
    };

    const handleTab = (event: ReactKeyboardEvent) => {
      if (event.key !== "Tab" || !onTabMove) return;
      event.preventDefault();
      event.stopPropagation();
      session.tab(event.shiftKey ? -1 : 1, setOp());
    };

    if (valueOptions?.editorKind === "select") {
      return (
        <CellEditorFrame session={session}>
          <PropertySelectEditor
            value={value}
            columnName={column.name}
            options={valueOptions.values}
            session={session}
          />
        </CellEditorFrame>
      );
    }

    const inputType =
      propType === "number"
        ? "number"
        : propType === "date"
          ? "date"
          : propType === "datetime"
            ? "datetime-local"
            : "text";

    const scalarOptions =
      propType === "text" && valueOptions?.editorKind === "text" ? valueOptions.values : [];

    const showDatePresets =
      (propType === "date" || propType === "datetime") &&
      isTaskDateField(column.id);

    const commitPreset = (days: number | null) => {
      setPickerOpen(false);
      session.commitAndFinish(
        days === null
          ? { op: "clear" }
          : {
              op: "set",
              value: parsePropertyInput(
                propType,
                presetDateValue(propType, draft, days),
              ),
            },
      );
    };

    // Inline editing is seamless cell text: no boxed field chrome, the
    // cell padding and sash borders already frame it.
    const cellInputClassName = cn(
      "h-6 w-full rounded-none border-0 bg-transparent px-0 py-0 shadow-none sat-type-compact dark:bg-transparent",
      propType === "number" && "tabular-nums",
      className,
    );

    const inputElement =
      scalarOptions.length > 0 ? (
        <SuggestionInput
          ref={inputRef}
          value={draft}
          options={scalarOptions}
          ariaLabel={"Edit " + column.name}
          inputClassName={cellInputClassName}
          commitOnPick
          onChange={setDraft}
          onEnter={(text) => {
            session.commitAndFinish({
              op: "set",
              value: parsePropertyInput(propType, text),
            });
          }}
          onBlurCommit={commitScalar}
          onTabMove={(direction) => session.tab(direction, setOp())}
          onEscape={() => session.cancel()}
        />
      ) : (
        <Input
          ref={inputRef}
          type={inputType}
          step={propType === "number" ? "any" : undefined}
          value={draft}
          aria-label={`Edit ${column.name}`}
          className={cellInputClassName}
          onClick={(event) => event.stopPropagation()}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event: ReactKeyboardEvent<HTMLInputElement>) => {
            if (event.key === "Enter") {
              event.preventDefault();
              event.stopPropagation();
              commitScalar();
            } else if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              session.cancel();
            } else {
              handleTab(event);
            }
          }}
          onBlur={() => {
            if (session.finished) return;
            if (showDatePresets && (!document.hasFocus() || document.activeElement === document.body)) return;
            commitScalar();
          }}
        />
      );

    if (showDatePresets) {
      return (
        <CellEditorFrame session={session}>
          <DatePresetPopover
            open={pickerOpen}
            onOpenChange={(nextOpen, reason) => {
              if (nextOpen || reason === undefined || reason === "escape-key") setPickerOpen(nextOpen);
            }}
            columnName={column.name}
            onPick={commitPreset}
          >
            {inputElement}
          </DatePresetPopover>
        </CellEditorFrame>
      );
    }

    return <CellEditorFrame session={session}>{inputElement}</CellEditorFrame>;
  }

  if (propType === "link" && value?.type === "link") {
    const label = value.name || value.path;
    return (
      <div className={cn("flex min-w-0 items-center gap-1", className)}>
        {onOpenPath ? (
          <UnstyledButton
            data-property-link={value.path}
            className="truncate text-left sat-type-compact text-[var(--sat-accent-primary)] hover:underline"
            onClick={(event) => {
              event.stopPropagation();
              onOpenPath(value.path, event);
            }}
          >
            {label}
          </UnstyledButton>
        ) : (
          <span className="truncate sat-type-compact text-[var(--sat-accent-primary)]">
            {label}
          </span>
        )}
        {canEdit && onStartEdit && !compact && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-label={`Edit ${column.name}`}
            className="h-4 w-4 shrink-0 p-0 opacity-0 group-hover/cell:opacity-100 focus-visible:opacity-100"
            onClick={(event) => {
              event.stopPropagation();
              onStartEdit();
            }}
          >
            <Icon name="pencil" size={10} />
          </Button>
        )}
      </div>
    );
  }

  const display = formatCell(value);
  const scalarText =
    column.id === "status" && display ? (
      <Badge
        variant="secondary"
        className={cn(
          "max-w-full truncate px-2 py-0 sat-type-micro font-medium",
          className,
        )}
      >
        {display}
      </Badge>
    ) : (
      <span
        className={cn(
          "block truncate sat-type-compact",
          (propType === "number" || propType === "date" || propType === "datetime") &&
            "tabular-nums",
          !display && "text-[var(--sat-text-faint)] opacity-50",
          className,
        )}
      >
        {display || (compact ? "" : "—")}
      </span>
    );

  if (canEdit && onStartEdit) {
    return (
      <UnstyledButton
        aria-label={`Edit ${column.name}`}
        className="min-w-0 max-w-full truncate text-left"
        onClick={(event) => {
          event.stopPropagation();
          onStartEdit();
        }}
      >
        {scalarText}
      </UnstyledButton>
    );
  }

  return scalarText;
}
