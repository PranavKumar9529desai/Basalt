import { Input } from "@workspace/ui/components/ui/input";
import { cn } from "@workspace/ui/lib/utils";
import { useEffect, useRef, useState } from "react";
import { useSettingItemLabel } from "../layout/SettingItem";

export interface SettingInputProps {
  value: string;
  onValueChange: (value: string) => void;
  placeholder?: string;
  type?: "text" | "number";
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  className?: string;
  /** Accessible name when not inside a SettingItem (which supplies it). */
  "aria-label"?: string;
  "aria-labelledby"?: string;
}

/** Debounce delay for text persistence — spec §4.4: 300ms or on blur. */
const DEBOUNCE_MS = 300;

/**
 * SettingInput — text/number input (ADR-030 §3 (Visual Primitives & Obsidian Layout Parity) / spec §4.4).
 * Local state while typing; persists after 300ms idle or on blur so the
 * store isn't churned per keystroke.
 */
export function SettingInput({
  value,
  onValueChange,
  placeholder,
  type = "text",
  min,
  max,
  step,
  disabled,
  className,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
}: SettingInputProps) {
  const itemLabelledBy = useSettingItemLabel();
  const [draft, setDraft] = useState(value);
  const committedRef = useRef(value);
  const draftRef = useRef(value);
  const onValueChangeRef = useRef(onValueChange);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    onValueChangeRef.current = onValueChange;
  });

  // Re-sync when the store value changes externally (e.g. reset, backend).
  useEffect(() => {
    if (value !== committedRef.current) {
      committedRef.current = value;
      draftRef.current = value;
      setDraft(value);
    }
  }, [value]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      if (draftRef.current !== committedRef.current) {
        committedRef.current = draftRef.current;
        onValueChangeRef.current(draftRef.current);
      }
    };
  }, []);

  const commit = (next: string) => {
    committedRef.current = next;
    onValueChange(next);
  };

  return (
    <Input
      type={type}
      value={draft}
      placeholder={placeholder}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy ?? itemLabelledBy}
      onChange={(e) => {
        draftRef.current = e.target.value;
        setDraft(e.target.value);
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(
          () => commit(e.target.value),
          DEBOUNCE_MS,
        );
      }}
      onBlur={() => {
        if (timerRef.current) clearTimeout(timerRef.current);
        if (draft !== committedRef.current) commit(draft);
      }}
      className={cn(
        "h-[30px] w-[160px] sat-type-body rounded-[5px] bg-[var(--sat-surface-3)] border-[var(--sat-layout-border)] text-[var(--sat-text-primary)] placeholder:text-[var(--sat-text-muted)] focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)]",
        className,
      )}
    />
  );
}
