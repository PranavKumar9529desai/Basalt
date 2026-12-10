import { useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, Ref } from "react";
import { Icon } from "@workspace/ui/components/icons";
import {
  Combobox,
  ComboboxChip,
  ComboboxChipRemove,
  ComboboxChips,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxItemText,
  ComboboxList,
  ComboboxValue,
} from "@workspace/ui/components/ui/combobox";

export interface PropertyTagEditorProps {
  ariaLabel: string;
  items: readonly string[];
  suggestions: readonly string[];
  placeholder?: string;
  onAdd: (tag: string) => void;
  onRemove: (tag: string) => void;
  onFinish: () => void;
  onTabMove?: (direction: 1 | -1) => void;
  onQueryChange?: (query: string) => void;
  ref?: Ref<HTMLInputElement>;
}

function normalizeTag(raw: string): string {
  return raw.trim().replace(/^#/, "").replace(/,$/, "").trim();
}

export function PropertyTagEditor({
  ariaLabel,
  items,
  suggestions,
  placeholder = "Add tag…",
  onAdd,
  onRemove,
  onFinish,
  onTabMove,
  onQueryChange,
  ref,
}: PropertyTagEditorProps) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const selectedRef = useRef<string[]>([...items]);

  const commitQuery = () => {
    const tag = normalizeTag(query);
    if (!tag || selectedRef.current.includes(tag)) return;
    selectedRef.current = [...selectedRef.current, tag];
    onAdd(tag);
  };

  const handleValueChange = (next: string | string[] | null) => {
    const arr = Array.isArray(next) ? next : [];
    for (const value of arr) {
      if (!selectedRef.current.includes(value)) {
        const tag = normalizeTag(value);
        if (tag) onAdd(tag);
      }
    }
    for (const value of selectedRef.current) {
      if (!arr.includes(value)) onRemove(value);
    }
    selectedRef.current = [...arr];
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Tab" && onTabMove) {
      event.preventDefault();
      event.stopPropagation();
      commitQuery();
      onTabMove(event.shiftKey ? -1 : 1);
    } else if (event.key === "Escape" && !open) {
      event.preventDefault();
      event.stopPropagation();
      onFinish();
    } else if (event.key === "," && query.trim()) {
      event.preventDefault();
      commitQuery();
    }
  };

  const handleBlur = (event: React.FocusEvent<HTMLDivElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    commitQuery();
    onFinish();
  };

  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- key/blur delegation for the combobox inside; not itself interactive
    <div className="min-w-0 flex-1" onKeyDown={handleKeyDown} onBlur={handleBlur}>
      <Combobox
        multiple
        allowCustomValue
        defaultValue={[...items]}
        defaultOpen
        itemToLabel={(value) => value}
        onValueChange={handleValueChange}
        onOpenChange={setOpen}
        onQueryChange={(next) => {
          setQuery(next);
          onQueryChange?.(next);
        }}
      >
        <ComboboxChips className="rounded-[5px] border border-input bg-transparent px-1.5 py-0.5">
          <ComboboxValue>
            {(state) =>
              ((state.value as string[]) ?? []).map((value, index) => (
                <ComboboxChip key={value} value={value}>
                  {state.labels[index] ?? value}
                  <ComboboxChipRemove aria-label={"Remove " + (state.labels[index] ?? value)}>
                    <Icon name="x" size={10} />
                  </ComboboxChipRemove>
                </ComboboxChip>
              ))}
          </ComboboxValue>
          <ComboboxInput
            ref={ref}
            aria-label={ariaLabel}
            placeholder={placeholder}
            className="h-5 min-w-16 flex-1 px-0.5"
          />
        </ComboboxChips>
        <ComboboxContent>
          <ComboboxEmpty>
            {(state) =>
              state.query ? "Press Enter to use \"" + state.query + "\"." : "No tags found."}
          </ComboboxEmpty>
          <ComboboxList>
            {suggestions.map((tag) => (
              <ComboboxItem key={tag} value={tag} label={tag}>
                <ComboboxItemText>{tag}</ComboboxItemText>
                <ComboboxItemIndicator>
                  <Icon name="check" size={12} />
                </ComboboxItemIndicator>
              </ComboboxItem>
            ))}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    </div>
  );
}
