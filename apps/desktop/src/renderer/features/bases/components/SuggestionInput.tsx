import { useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, Ref } from "react";
import { Icon } from "@workspace/ui/components/icons";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxItemText,
  ComboboxList,
} from "@workspace/ui/components/ui/combobox";
import type { ValueOption } from "../lib/valueOptions";

export interface SuggestionInputProps {
  value: string;
  options: readonly ValueOption[];
  ariaLabel: string;
  placeholder?: string;
  className?: string;
  inputClassName?: string;
  commitOnPick?: boolean;
  ref?: Ref<HTMLInputElement>;
  onChange: (text: string) => void;
  onEnter?: (text: string) => void;
  onBlurCommit?: () => void;
  onTabMove?: (direction: 1 | -1) => void;
  onEscape?: () => void;
}

export function SuggestionInput({
  value,
  options,
  ariaLabel,
  placeholder,
  className,
  inputClassName,
  commitOnPick = false,
  ref,
  onChange,
  onEnter,
  onBlurCommit,
  onTabMove,
  onEscape,
}: SuggestionInputProps) {
  const [open, setOpen] = useState(false);
  const highlightedRef = useRef<string | null>(null);
  const labelFor = (entry: string) => options.find((option) => option.value === entry)?.label ?? entry;

  const handleKeyDownCapture = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Enter") {
      if (open && highlightedRef.current) return;
      event.preventDefault();
      event.stopPropagation();
      onEnter?.(value);
    } else if (event.key === "Tab" && onTabMove) {
      event.preventDefault();
      event.stopPropagation();
      onTabMove(event.shiftKey ? -1 : 1);
    } else if (event.key === "Escape" && !open && onEscape) {
      event.preventDefault();
      event.stopPropagation();
      onEscape();
    }
  };

  return (
    <div className={className} onKeyDownCapture={handleKeyDownCapture}>
      <Combobox
        allowCustomValue
        value={value || null}
        query={value}
        itemToLabel={labelFor}
        onOpenChange={setOpen}
        onHighlight={(next) => {
          highlightedRef.current = next;
        }}
        onQueryChange={(next) => onChange(next)}
        onValueChange={(next) => {
          if (typeof next !== "string") return;
          onChange(next);
          if (commitOnPick) onEnter?.(next);
        }}
      >
        <ComboboxInput
          ref={ref}
          aria-label={ariaLabel}
          placeholder={placeholder}
          className={inputClassName}
          onBlur={() => onBlurCommit?.()}
        />
        <ComboboxContent className="max-h-56">
          <ComboboxEmpty>
            {(state) =>
              state.query ? "Press Enter to use \"" + state.query + "\"." : "No options found."}
          </ComboboxEmpty>
          <ComboboxList>
            {options.map((option) => (
              <ComboboxItem key={option.value} value={option.value} label={option.label}>
                <ComboboxItemText>{option.label}</ComboboxItemText>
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
