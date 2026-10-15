import { IconArrowDown, IconArrowUp, IconCornerDownLeft } from "@tabler/icons-react";
import { useRef } from "react";
import {
  PaletteCloseButton,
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
  breadcrumbs,
  placeholder = "Type a command...",
  emptyText = "No commands found.",
  isLoading = false,
}: CommandPaletteProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = "command-palette-results";
  return (
    <PaletteShell open={open} onOpenChange={onOpenChange}>
      {breadcrumbs && breadcrumbs.length > 0 && (
        <div className="flex gap-2 px-4 py-2 text-xs text-[var(--sat-text-muted)] border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)]">
          {breadcrumbs.map((crumb, index) => <span key={`${index}-${crumb}`}>{crumb}</span>)}
        </div>
      )}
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
        rightAccessory={<PaletteCloseButton onClick={() => onOpenChange(false)} />}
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
          { icon: <span className="flex items-center gap-0.5"><IconArrowUp size={10} /><IconArrowDown size={10} /></span>, label: "to navigate" },
          { icon: <IconCornerDownLeft size={10} />, label: "to use" },
          { icon: <span className="px-1.5 py-0.5 rounded text-[9px] uppercase">esc</span>, label: "to dismiss" },
        ]}
      />
    </PaletteShell>
  );
}
