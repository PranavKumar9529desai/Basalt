import { useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { Select } from "@workspace/ui/components/ui/select";
import type { PropertyMutationOp } from "../lib/commands";
import { formatCell } from "../lib/formatCell";
import type { ValueOption } from "../lib/valueOptions";
import type { BaseCellValue } from "../types";

export interface PropertySelectEditorProps {
  value: BaseCellValue | undefined;
  columnName: string;
  options: readonly ValueOption[];
  onMutate: (op: PropertyMutationOp) => Promise<void> | void;
  onCancelEdit?: () => void;
  onTabMove?: (direction: 1 | -1) => void;
}

export function PropertySelectEditor({
  value,
  columnName,
  options,
  onMutate,
  onCancelEdit,
  onTabMove,
}: PropertySelectEditorProps) {
  const [draft, setDraft] = useState(() => formatCell(value));
  const [pickerOpen, setPickerOpen] = useState(true);
  const committedRef = useRef(false);

  const handleTab = (event: ReactKeyboardEvent) => {
    if (event.key !== "Tab" || !onTabMove) return;
    event.preventDefault();
    event.stopPropagation();
    const scope =
      (event.target as HTMLElement).closest('[data-slot="select-popup"]') ??
      document;
    const highlightedText = scope
      .querySelector("[data-highlighted]")
      ?.textContent?.trim();
    const highlighted = highlightedText
      ? options.find(
          (option) =>
            option.label === highlightedText || option.value === highlightedText,
        )?.value
      : undefined;
    const nextValue = highlighted ?? draft;
    if (!committedRef.current) {
      committedRef.current = true;
      setDraft(nextValue);
      void onMutate({ op: "set", value: { type: "text", value: nextValue } });
    }
    onTabMove(event.shiftKey ? -1 : 1);
  };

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
        aria-label={`Edit ${columnName}`}
        className="h-6 w-full px-1.5 py-0 sat-type-compact"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={handleTab}
      >
        <Select.Value placeholder={columnName} />
        <Select.Icon />
      </Select.Trigger>
      <Select.Content onKeyDownCapture={handleTab}>
        <Select.List>
          {options.map((option) => (
            <Select.Item key={option.value} value={option.value}>
              <Select.ItemText>{option.label}</Select.ItemText>
            </Select.Item>
          ))}
        </Select.List>
      </Select.Content>
    </Select.Root>
  );
}
