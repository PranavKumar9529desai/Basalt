import { useRef } from "react";
import { SearchInput } from "@workspace/ui/components/ui/search-input";

export interface SettingsSearchProps {
  value: string;
  onChange: (query: string) => void;
  autoFocus?: boolean;
}

/**
 * SettingsSearch — the sidebar's header search input (ADR-030 §4 (Navigation & Sidebar Architecture) / spec §2.1).
 * The shared search field supplies the glyph, the clear affordance (which
 * returns focus) and the filled-Escape clear; Escape in an empty field is
 * left to the parent.
 */
export function SettingsSearch({
  value,
  onChange,
  autoFocus,
}: SettingsSearchProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <SearchInput
      ref={inputRef}
      aria-label="Search settings"
      placeholder="Search settings..."
      value={value}
      onChange={(event) => onChange(event.target.value)}
      clearLabel="Clear settings search"
      onClear={() => {
        onChange("");
        inputRef.current?.focus();
      }}
      // eslint-disable-next-line jsx-a11y/no-autofocus -- Intentional: focus search when settings opens (spec §2.1)
      autoFocus={autoFocus}
      size="default"
      groupClassName="h-8 rounded-md"
    />
  );
}
