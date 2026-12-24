import { useEffect, useRef, useState } from "react";
import { Icon } from "@workspace/ui/components/icons";
import {
  Autocomplete,
  AutocompleteContent,
  AutocompleteEmpty,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteItemIcon,
  AutocompleteItemText,
  AutocompleteList,
} from "@workspace/ui/components/ui/autocomplete";
import { useViewServices } from "@workspace/views/react";
import {
  getFilterValueSuggestions,
  type FilterValueSuggestion,
} from "../lib/filterSuggestions";
import type { BaseResult } from "../types";

export interface FilterValueInputProps {
  property: string;
  operator: string;
  value: string;
  result: BaseResult | null;
  onChange: (value: string) => void;
  onCommit: (value: string) => void;
}

export function FilterValueInput({
  property,
  operator,
  value,
  result,
  onChange,
  onCommit,
}: FilterValueInputProps) {
  const services = useViewServices();
  const [open, setOpen] = useState(false);
  const [suggestions, setSuggestions] = useState<FilterValueSuggestion[]>([]);
  const pickedValueRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const vaultFolders = services.listFolders?.();
    void getFilterValueSuggestions({
      property,
      operator,
      query: value,
      result,
      vaultFolders,
    }).then((items) => {
      if (cancelled) return;
      setSuggestions(items);
    });
    return () => {
      cancelled = true;
    };
  }, [open, property, operator, value, result, services]);

  const items = suggestions.map((item) => ({ value: item.value, label: item.label }));

  return (
    <div className="min-w-20 flex-1">
      <Autocomplete
        value={value}
        onValueChange={(next, details) => {
          pickedValueRef.current = details.item?.value ?? null;
          onChange(next);
        }}
        open={open}
        onOpenChange={setOpen}
        openOnFocus
        items={items}
        filter={false}
        submitOnSelect
        onSubmit={(next, details) => {
          const committed = pickedValueRef.current ?? next;
          pickedValueRef.current = null;
          details.event?.preventDefault();
          onCommit(committed);
        }}
      >
        <AutocompleteInput
          aria-label="Filter value"
          placeholder="Value…"
          className="h-7 w-full sat-type-compact"
        />
        <AutocompleteContent>
          <AutocompleteEmpty>No matching values</AutocompleteEmpty>
          <AutocompleteList>
            {() =>
              suggestions.map((item) => (
                <AutocompleteItem key={item.value} value={item.value} label={item.label}>
                  {item.icon ? (
                    <AutocompleteItemIcon>
                      <Icon name={item.icon} size={12} className="shrink-0 text-[var(--sat-text-muted)]" />
                    </AutocompleteItemIcon>
                  ) : null}
                  <AutocompleteItemText>{item.label}</AutocompleteItemText>
                </AutocompleteItem>
              ))
            }
          </AutocompleteList>
        </AutocompleteContent>
      </Autocomplete>
    </div>
  );
}
