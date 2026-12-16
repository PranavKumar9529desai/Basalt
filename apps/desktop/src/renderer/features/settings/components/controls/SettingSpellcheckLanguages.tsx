import { useEffect, useMemo, useState } from "react";
import { createSpellcheck } from "@workspace/platform";
import { getViewEndpoints } from "@workspace/views";
import { Icon } from "@workspace/ui/components/icons";
import { Button } from "@workspace/ui/components/ui/button";
import { Checkbox } from "@workspace/ui/components/ui/checkbox";
import { Input } from "@workspace/ui/components/ui/input";
import { Label } from "@workspace/ui/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/ui/popover";

export interface SettingSpellcheckLanguagesProps {
  value: string[];
  onValueChange: (next: string[]) => void;
  disabled?: boolean;
}

/**
 * Multi-select spellcheck language picker for Windows and Linux.
 * Displays active session languages when persisted `value` is empty (OS locale
 * default) and updates the Electron session live on change.
 */
export function SettingSpellcheckLanguages({
  value,
  onValueChange,
  disabled,
}: SettingSpellcheckLanguagesProps) {
  const [available, setAvailable] = useState<string[]>([]);
  const [active, setActive] = useState<string[]>([]);
  const [filter, setFilter] = useState("");

  useEffect(() => {
    let cancelled = false;
    void createSpellcheck(getViewEndpoints())
      .getLanguages()
      .then((info) => {
      if (cancelled) return;
      setAvailable(info.available);
      setActive(info.active);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const selected = useMemo(() => {
    if (value.length > 0) return value;
    return active;
  }, [value, active]);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return available;
    return available.filter((lang) => lang.toLowerCase().includes(q));
  }, [available, filter]);

  const toggleLanguage = (lang: string) => {
    const next = selected.includes(lang)
      ? selected.filter((item) => item !== lang)
      : [...selected, lang];
    onValueChange(next);
    void createSpellcheck(getViewEndpoints())
      .setLanguages(next)
      .then((applied) => {
      if (applied.length > 0) setActive(applied);
    });
  };

  const summary =
    selected.length > 0
      ? value.length === 0
        ? `System default (${selected.join(", ")})`
        : selected.join(", ")
      : "System default";

  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            aria-label="Spellcheck languages"
            disabled={disabled || available.length === 0}
            className="min-w-[160px] justify-between gap-2"
          />
        }
      >
        <span className="truncate sat-type-compact">{summary}</span>
        <Icon name="chevron-down" size={12} />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[240px] p-2">
        <Input
          value={filter}
          aria-label="Filter spellcheck languages"
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filter languages..."
          spellCheck={false}
          className="mb-2"
        />
        <div className="max-h-[220px] space-y-1 overflow-y-auto pr-1">
          {filtered.map((lang) => {
            const checked = selected.includes(lang);
            return (
              <Label
                key={lang}
                className="flex cursor-pointer items-center gap-2 rounded-[var(--sat-radius-sm)] px-2 py-1 sat-type-compact font-normal hover:bg-[var(--sat-surface-2)]"
              >
                <Checkbox.Root
                  aria-label={`Use ${lang} for spellcheck`}
                  checked={checked}
                  onCheckedChange={() => toggleLanguage(lang)}
                />
                <span className="text-[var(--sat-text-primary)]">{lang}</span>
              </Label>
            );
          })}
          {filtered.length === 0 && (
            <div className="px-2 py-1 sat-type-compact text-[var(--sat-text-muted)]">
              No matching languages
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
