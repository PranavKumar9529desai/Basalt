import { useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { invoke } from "@tauri-apps/api/core";
import { Button } from "@workspace/ui/components/ui/button";
import { Input } from "@workspace/ui/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/ui/popover";

let systemFontsRequest: Promise<string[]> | undefined;

function loadSystemFonts(): Promise<string[]> {
  systemFontsRequest ??= invoke<string[]>("get_system_fonts");
  return systemFontsRequest;
}

export interface SettingFontPickerProps {
  value: string;
  onValueChange: (value: string) => void;
  disabled?: boolean;
  label?: string;
}

export function SettingFontPicker({
  value,
  onValueChange,
  disabled,
  label = "Font",
}: SettingFontPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [fonts, setFonts] = useState<string[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLFieldSetElement>(null);

  useEffect(() => {
    let active = true;
    loadSystemFonts().then(
      (result) => {
        if (active) setFonts(result);
      },
      () => {
        if (active) setLoadError(true);
      },
    );
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (open) searchRef.current?.focus();
  }, [open]);

  const options = useMemo(() => {
    const filteredFonts = (fonts ?? []).filter((family) =>
      family.toLowerCase().includes(query.trim().toLowerCase()),
    );
    const unavailable =
      value && (!fonts || !fonts.includes(value))
        ? [{ label: `Unavailable: ${value}`, value }]
        : [];
    return [
      { label: "Default", value: "" },
      ...unavailable,
      ...filteredFonts.map((family) => ({ label: family, value: family })),
    ];
  }, [fonts, query, value]);

  const virtualizer = useVirtualizer({
    count: options.length,
    getScrollElement: () => listRef.current,
    estimateSize: () => 32,
    overscan: 6,
    enabled: open,
    initialRect: { width: 320, height: 256 },
  });

  const choose = (nextValue: string) => {
    onValueChange(nextValue);
    setOpen(false);
    setQuery("");
  };

  const onSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const direction = event.key === "ArrowDown" ? 1 : -1;
      const nextIndex = Math.max(
        0,
        Math.min(options.length - 1, activeIndex + direction),
      );
      setActiveIndex(nextIndex);
      virtualizer.scrollToIndex(nextIndex);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const option = options[activeIndex];
      if (option) choose(option.value);
    }
  };

  const currentLabel =
    value === ""
      ? "Default"
      : fonts && fonts.includes(value)
        ? value
        : `Unavailable: ${value}`;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            disabled={disabled}
            aria-label={label}
            className="min-w-[180px] justify-between"
          >
            <span className="truncate">{currentLabel}</span>
            <span aria-hidden="true">⌄</span>
          </Button>
        }
      />
      <PopoverContent className="w-80" align="end">
        <Input
          ref={searchRef}
          aria-label="Search installed fonts"
          placeholder="Search installed fonts..."
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={onSearchKeyDown}
        />
        <fieldset
          ref={listRef}
          aria-label={`${label} choices`}
          className="m-0 h-64 min-w-0 overflow-auto border border-[var(--sat-layout-border)] p-0"
        >
          <div
            style={{ height: virtualizer.getTotalSize(), position: "relative" }}
          >
            {virtualizer.getVirtualItems().map((item) => {
              const option = options[item.index];
              return (
                <Button
                  key={`${option.value}:${option.label}`}
                  type="button"
                  variant="ghost"
                  size="sm"
                  tabIndex={-1}
                  aria-pressed={option.value === value}
                  onMouseMove={() => setActiveIndex(item.index)}
                  onClick={() => choose(option.value)}
                  className={`absolute left-0 top-0 h-8 w-full justify-start rounded-none px-2 text-sm ${activeIndex === item.index ? "bg-[var(--sat-surface-2)]" : ""}`}
                  style={{ transform: `translateY(${item.start}px)` }}
                >
                  <span className="truncate">{option.label}</span>
                </Button>
              );
            })}
          </div>
        </fieldset>
        {loadError ? (
          <p className="text-xs text-[var(--sat-state-warning)]">
            Unable to load installed fonts
          </p>
        ) : fonts?.length === 0 ? (
          <p className="text-xs text-[var(--sat-text-muted)]">
            No installed fonts found
          </p>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
