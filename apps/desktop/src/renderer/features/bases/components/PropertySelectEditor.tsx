import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { Icon } from "@workspace/ui/components/icons";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemText,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/ui/select";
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
  const [pickerOpen, setPickerOpen] = useState(false);
  const committedRef = useRef(false);
  const highlightedRef = useRef<string | null>(null);

  // Open after mount: a list rendered open at mount skips ui-sdk's
  // open-transition highlight/focus setup, and ArrowDown then throws.
  useEffect(() => {
    setPickerOpen(true);
  }, []);

  const handleTab = (event: ReactKeyboardEvent) => {
    if (event.key !== "Tab" || !onTabMove) return;
    event.preventDefault();
    event.stopPropagation();
    const nextValue = highlightedRef.current ?? draft;
    if (!committedRef.current) {
      committedRef.current = true;
      setDraft(nextValue);
      void onMutate({ op: "set", value: { type: "text", value: nextValue } });
    }
    onTabMove(event.shiftKey ? -1 : 1);
  };

  return (
    <Select
      value={draft || null}
      placeholder={columnName}
      open={pickerOpen}
      onOpenChange={(nextOpen) => {
        setPickerOpen(nextOpen);
        if (!nextOpen && !committedRef.current) onCancelEdit?.();
      }}
      onValueChange={(next) => {
        if (!next) return;
        committedRef.current = true;
        setDraft(next);
        void onMutate({ op: "set", value: { type: "text", value: next } });
        onCancelEdit?.();
      }}
      onHighlight={(next) => {
        highlightedRef.current = next;
      }}
    >
      <SelectTrigger
        aria-label={`Edit ${columnName}`}
        className="h-6 w-full px-1.5 py-0 sat-type-compact"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={handleTab}
      >
        <SelectValue />
        <Icon
          name="chevron-down"
          size={12}
          className="shrink-0 text-[var(--sat-text-muted)]"
        />
      </SelectTrigger>
      <SelectContent onKeyDownCapture={handleTab}>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            <SelectItemText>{option.label}</SelectItemText>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
