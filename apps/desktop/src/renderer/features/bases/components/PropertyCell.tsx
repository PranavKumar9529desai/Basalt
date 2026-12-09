import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from "react";
import { Icon } from "@workspace/ui/components/icons";
import { Badge } from "@workspace/ui/components/ui/badge";
import { Button, UnstyledButton } from "@workspace/ui/components/ui/button";
import { Checkbox } from "@workspace/ui/components/ui/checkbox";
import { Input } from "@workspace/ui/components/ui/input";
import { Select } from "@workspace/ui/components/ui/select";
import { cn } from "@workspace/ui/lib/utils";
import type { PropertyMutationOp } from "../lib/commands";
import {
  formatCell,
  isMutableProperty,
  listItemsFromCell,
  parsePropertyInput,
  resolvePropertyType,
} from "../lib/formatCell";
import { isEditableNotePath } from "../lib/table";
import { mergeTagOptions, type ValueOptions } from "../lib/valueOptions";
import { useVaultTagSuggestions } from "../hooks/useVaultTagSuggestions";
import { DatePresetPopover, isTaskDateField, presetDateValue } from "./DatePresetPopover";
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
    (editable ?? (isMutableProperty(column.id) && isEditableNotePath(rowPath) && !isFolder)) &&
    Boolean(onMutate);
  const propType = resolvePropertyType(column.kind, value);
  const [draft, setDraft] = useState("");
  const [tagDraft, setTagDraft] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const committedRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const datalistId = useId();
  const isTagColumn = column.id === "file.tags" || column.id === "tags";
  const vaultTags = useVaultTagSuggestions(
    editing && isTagColumn && propType === "list",
    tagDraft,
  );

  useEffect(() => {
    if (!editing) return;
    committedRef.current = false;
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
            "max-w-full truncate text-left sat-type-compact text-[var(--sat-accent-primary)] hover:underline",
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
        >
          <Checkbox.Indicator />
        </Checkbox.Root>
      </div>
    );
  }

  if (propType === "list") {
    const items = listItemsFromCell(value);
    const suggestions = mergeTagOptions(vaultTags, valueOptions?.values ?? [], items);
    const commitAddTag = (raw: string) => {
      const trimmed = raw.trim().replace(/^#/, "");
      if (!trimmed || !onMutate) return;
      void onMutate({
        op: "listAdd",
        item: { type: "text", value: trimmed },
      });
      setTagDraft("");
    };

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
              void onMutate({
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
        <div className={cn("flex min-w-0 flex-wrap items-center gap-1", className)}>
          {badges}
          <Input
            ref={inputRef}
            list={suggestions.length > 0 ? datalistId : undefined}
            value={tagDraft}
            placeholder="Add item…"
            aria-label={`Add to ${column.name}`}
            className="h-5 w-24 min-w-16 px-1.5 py-0 sat-type-micro"
            onClick={(event) => event.stopPropagation()}
            onChange={(event) => setTagDraft(event.target.value)}
            onKeyDown={(event: ReactKeyboardEvent<HTMLInputElement>) => {
              if (event.key === "Enter") {
                event.preventDefault();
                event.stopPropagation();
                if (tagDraft.trim()) {
                  commitAddTag(tagDraft);
                } else {
                  onCancelEdit?.();
                }
              } else if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                onCancelEdit?.();
              } else if (event.key === "Tab" && onTabMove) {
                event.preventDefault();
                event.stopPropagation();
                if (tagDraft.trim()) commitAddTag(tagDraft);
                committedRef.current = true;
                onTabMove(event.shiftKey ? -1 : 1);
              }
            }}
            onBlur={() => {
              if (committedRef.current) {
                committedRef.current = false;
                return;
              }
              if (tagDraft.trim()) {
                commitAddTag(tagDraft);
              }
              onCancelEdit?.();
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
        </div>
      );
    }

    const display = (
      <div className={cn("flex min-w-0 flex-wrap items-center gap-1", className)}>
        {badges}
        {items.length === 0 &&
          canEdit &&
          !compact && (
            <span className="sat-type-micro text-[var(--sat-text-faint)]">—</span>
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
    const commitScalar = (finish = true) => {
      if (committedRef.current) return;
      committedRef.current = true;
      const nextValue = parsePropertyInput(propType, draft);
      void onMutate({ op: "set", value: nextValue });
      if (finish) onCancelEdit?.();
    };

    const handleTab = (event: ReactKeyboardEvent) => {
      if (event.key !== "Tab" || !onTabMove) return;
      event.preventDefault();
      event.stopPropagation();
      commitScalar(false);
      onTabMove(event.shiftKey ? -1 : 1);
    };

    if (valueOptions?.editorKind === "select") {
      return (
        <Select.Root
          value={draft || null}
          open={pickerOpen}
          onOpenChange={(nextOpen) => {
            setPickerOpen(nextOpen);
            if (!nextOpen && !committedRef.current) onCancelEdit?.();
          }}
          onValueChange={(next) => {
            if (typeof next !== "string" || !next) return;
            committedRef.current = true;
            setDraft(next);
            void onMutate({ op: "set", value: { type: "text", value: next } });
            onCancelEdit?.();
          }}
        >
          <Select.Trigger
            aria-label={`Edit ${column.name}`}
            className="h-6 w-full px-1.5 py-0 sat-type-compact"
            onClick={(event) => event.stopPropagation()}
            onKeyDown={handleTab}
          >
            <Select.Value placeholder={column.name} />
            <Select.Icon />
          </Select.Trigger>
          <Select.Content onKeyDownCapture={handleTab}>
            <Select.List>
              {valueOptions.values.map((option) => (
                <Select.Item key={option.value} value={option.value}>
                  <Select.ItemText>{option.label}</Select.ItemText>
                </Select.Item>
              ))}
            </Select.List>
          </Select.Content>
        </Select.Root>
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
      if (committedRef.current) return;
      committedRef.current = true;
      setPickerOpen(false);
      if (days === null) {
        void onMutate({ op: "clear" });
      } else {
        void onMutate({
          op: "set",
          value: parsePropertyInput(propType, presetDateValue(propType, draft, days)),
        });
      }
      onCancelEdit?.();
    };

    const inputElement = (
      <Input
        ref={inputRef}
        type={inputType}
        step={propType === "number" ? "any" : undefined}
        list={scalarOptions.length > 0 ? datalistId : undefined}
        value={draft}
        aria-label={`Edit ${column.name}`}
        className={cn(
          "h-6 w-full px-1.5 py-0 sat-type-compact",
          propType === "number" && "tabular-nums",
          className,
        )}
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
            committedRef.current = true;
            onCancelEdit?.();
          } else {
            handleTab(event);
          }
        }}
        onBlur={() => {
          if (committedRef.current) return;
          if (showDatePresets && (!document.hasFocus() || document.activeElement === document.body)) return;
          commitScalar();
        }}
      />
    );

    const datalistElement = scalarOptions.length > 0 ? (
      <datalist id={datalistId}>
        {scalarOptions.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </datalist>
    ) : null;

    if (showDatePresets) {
      return (
        <>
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
          {datalistElement}
        </>
      );
    }

    return (
      <>
        {inputElement}
        {datalistElement}
      </>
    );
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
  const scalarText = (
    <span
      className={cn(
        "block truncate sat-type-compact",
        (propType === "number" || propType === "date" || propType === "datetime") &&
          "tabular-nums",
        !display && "text-[var(--sat-text-faint)]",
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
