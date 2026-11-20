import { Icon } from "@workspace/ui/components/icons";
import { useRef } from "react";
import {
  PaletteShell,
  PaletteShellFooter,
  PaletteShellHeader,
  PaletteVirtualList,
} from "../palette-shell";
import { CommandItemRow } from "./CommandItemRow";
import type { CommandPaletteProps } from "./types";

export type { CommandItemProps, CommandPaletteProps } from "./types";

export function CommandPalette({
  open,
  onOpenChange,
  query,
  onQueryChange,
  items,
  selectedIndex,
  onSelect,
  onTogglePin,
  onKeyDown,
  placeholder = "Type a command...",
  emptyText = "No commands found.",
  isLoading = false,
}: CommandPaletteProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = "command-palette-results";
  return (
    <PaletteShell open={open} onOpenChange={onOpenChange}>
      <PaletteShellHeader
        inputRef={inputRef}
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        placeholder={placeholder}
        isLoading={isLoading}
        onKeyDown={onKeyDown}
        inputProps={{
          role: "combobox",
          "aria-expanded": open,
          "aria-controls": listId,
          "aria-activedescendant": items[selectedIndex] ? `${listId}-item-${selectedIndex}` : undefined,
          "aria-autocomplete": "list",
        }}
        onClear={() => {
          onQueryChange("");
          inputRef.current?.focus();
        }}
        onClose={() => onOpenChange(false)}
      />
      <PaletteVirtualList
        id={listId}
        ariaLabel="Commands"
        items={items}
        selectedIndex={selectedIndex}
        getItemKey={(item) => item.id}
        renderItem={(item, isSelected, optionId, select) => (
          <CommandItemRow
            command={item}
            isSelected={isSelected}
            optionId={optionId}
            onSelect={select}
            onTogglePin={item.canPin && onTogglePin ? () => {
              onTogglePin(item);
              inputRef.current?.focus();
            } : undefined}
          />
        )}
        onSelect={onSelect}
        emptyText={emptyText}
        maxHeight={450}
      />
      <PaletteShellFooter
        hints={[
          { icon: <span className="flex items-center gap-0.5"><Icon name="arrow-up" size={10} /><Icon name="arrow-down" size={10} /></span>, label: "to navigate" },
          { icon: <Icon name="corner-down-left" size={10} />, label: "to use" },
          { icon: <span className="px-1.5 py-0.5 rounded sat-type-micro uppercase">esc</span>, label: "to dismiss" },
        ]}
      />
    </PaletteShell>
  );
}
