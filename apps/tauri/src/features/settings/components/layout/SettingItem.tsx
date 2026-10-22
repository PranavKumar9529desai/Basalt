import { cn } from "@workspace/ui/lib/utils";
import type React from "react";

export interface SettingItemProps {
  /** Setting name — left column, medium font, high contrast. */
  name: React.ReactNode;
  /** Setting description — muted, relaxed line height. */
  description?: React.ReactNode;
  /** Right-column control widget(s). */
  children?: React.ReactNode;
  /** Persistence tier name shown as a leading badge (ADR-030 §6, ADR-083). */
  scope?: "app" | "vault";
  className?: string;
}

/** Tiny indicator for where a value persists (ADR-030 §6). */
export interface ScopeBadgeProps {
  scope: "app" | "vault";
}

/** Badge naming the tier a setting value persists in (ADR-030 §6, ADR-083). */
export function ScopeBadge({ scope }: ScopeBadgeProps) {
  return (
    <span
      className={cn(
        "shrink-0 rounded px-1.5 py-px text-[10px] leading-4 font-medium select-none",
        "border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)]",
        "text-[var(--sat-text-muted)]",
      )}
    >
      {scope === "vault" ? "This vault" : "App-wide"}
    </span>
  );
}

/**
 * SettingItem — the structural building block of every settings page
 * (ADR-030 §3 (Visual Primitives & Obsidian Layout Parity)). Obsidian two-column rhythm: name + description
 * on the left, control widget right-aligned. Top-aligned (`items-start`)
 * rows inside a card; the owning SettingGroup draws the hairline
 * dividers between rows.
 */
export function SettingItem({
  name,
  description,
  children,
  scope,
  className,
}: SettingItemProps) {
  return (
    <div
      className={cn(
        "flex items-start justify-between gap-6 px-4 py-3.5",
        className,
      )}
    >
      <div className="flex flex-col flex-1 min-w-0 pr-4">
        <span className="text-[13px] font-medium text-[var(--sat-text-primary)] select-none">
          {name}
        </span>
        {description && (
          <div className="text-xs text-[var(--sat-text-muted)] mt-0.5 leading-relaxed">
            {description}
          </div>
        )}
      </div>
      <div className="flex items-center justify-end shrink-0 gap-2 min-w-0">
        {scope ? <ScopeBadge scope={scope} /> : null}
        {children}
      </div>
    </div>
  );
}
