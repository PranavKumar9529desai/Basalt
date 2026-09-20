import type React from "react";
import { cn } from "@workspace/ui/lib/utils";
import { SettingHeading } from "./SettingHeading";

export interface SettingGroupProps {
  /** Optional sub-section heading above the card. */
  heading?: string;
  /** Heading subtext if `heading` is specified. */
  description?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

/**
 * SettingGroup — tinted card container (Obsidian `setting-group` /
 * `setting-items` block, ADR-037 §2). Renders SettingItem rows as one
 * rounded card with internal hairlines; consecutive groups stack with
 * a 24px pause — the modern Obsidian settings rhythm, replacing the
 * old flat full-width border rows.
 */
export function SettingGroup({
  heading,
  description,
  children,
  className,
}: SettingGroupProps) {
  return (
    <section className={cn("mt-6 first:mt-0", className)}>
      {heading && <SettingHeading title={heading} description={description} />}
      <div className="divide-y divide-[var(--sat-layout-border)] overflow-hidden rounded-xl bg-[var(--sat-surface-2)]">
        {children}
      </div>
    </section>
  );
}