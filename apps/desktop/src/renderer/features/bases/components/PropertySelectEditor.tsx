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
import { formatCell } from "../lib/formatCell";
import type { ValueOption } from "../lib/valueOptions";
import type { BaseCellValue } from "../types";
import type { CellEditorSession } from "./CellEditorSession";

export interface PropertySelectEditorProps {
  value: BaseCellValue | undefined;
  columnName: string;
  options: readonly ValueOption[];
  session: CellEditorSession;
}

export function PropertySelectEditor({
  value,
  columnName,
  options,
  session,
}: PropertySelectEditorProps) {
  const [draft, setDraft] = useState(() => formatCell(value));
  const [pickerOpen, setPickerOpen] = useState(false);
  const highlightedRef = useRef<string | null>(null);

  useEffect(() => {
    setPickerOpen(true);
  }, []);

  const handleTab = (event: ReactKeyboardEvent) => {
    if (event.key !== "Tab") return;
    event.preventDefault();
    event.stopPropagation();
    const nextValue = highlightedRef.current ?? draft;
    session.tab(event.shiftKey ? -1 : 1, {
      op: "set",
      value: { type: "text", value: nextValue },
    });
  };

  return (
    <Select
      value={draft || null}
      placeholder={columnName}
      open={pickerOpen}
      onOpenChange={(nextOpen) => {
        setPickerOpen(nextOpen);
        if (!nextOpen && !session.finished) session.cancel();
      }}
      onValueChange={(next) => {
        if (!next) return;
        setDraft(next);
        session.commitAndFinish({
          op: "set",
          value: { type: "text", value: next },
        });
      }}
      onHighlight={(next) => {
        highlightedRef.current = next;
      }}
    >
      <SelectTrigger
        aria-label={"Edit " + columnName}
        className="h-6 w-full bg-transparent px-0 py-0 sat-type-compact hover:bg-transparent focus:ring-0"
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
