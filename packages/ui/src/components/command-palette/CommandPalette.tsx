import { IconArrowDown, IconArrowUp, IconCornerDownLeft } from "@tabler/icons-react";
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
  onKeyDown,
  breadcrumbs,
  onBack,
  placeholder = "Type a command...",
  emptyText = "No commands found.",
}: CommandPaletteProps) {
  const listId = "command-palette-results";
  return (
    <PaletteShell open={open} onOpenChange={onOpenChange}>
      {breadcrumbs && breadcrumbs.length > 0 && (
        <div className="flex gap-2 px-4 pt-3 text-xs text-[var(--sat-text-muted)]">
          {breadcrumbs.map((crumb, index) => <span key={`${index}-${crumb}`}>{crumb}</span>)}
        </div>
      )}
      <PaletteShellHeader
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        placeholder={placeholder}
        onKeyDown={onKeyDown ?? ((event) => {
          if (event.key === "Backspace" && query.length === 0) onBack?.();
        })}
        inputProps={{
          role: "combobox",
          "aria-expanded": open,
          "aria-controls": listId,
          "aria-activedescendant": items[selectedIndex] ? `${listId}-item-${selectedIndex}` : undefined,
          "aria-autocomplete": "list",
        }}
        rightAccessory={<PaletteCloseButton onClick={() => onOpenChange(false)} />}
      />
      <div className="mx-4 h-px bg-border/20" />
      <PaletteVirtualList
        id={listId}
        ariaLabel="Commands"
        items={items}
        selectedIndex={selectedIndex}
        getItemKey={(item) => item.id}
        renderItem={(item, isSelected, optionId, select) => (
          <CommandItemRow command={item} isSelected={isSelected} optionId={optionId} onSelect={select} />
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
