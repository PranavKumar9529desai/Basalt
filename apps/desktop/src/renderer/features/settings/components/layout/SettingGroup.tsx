import type React from "react";

export interface SettingGroupProps {
  /** Optional sub-section heading above the card. */
  heading?: string;
  /** Heading subtext if `heading` is specified. */
  description?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * SettingGroup — one tinted settings card (Obsidian `setting-group` /
 * `setting-items`, ADR-030 §2). Renders rows as a single rounded card
 * with internal hairlines; the owning list spaces cards (`space-y-6`).
 */
export function SettingGroup({
  heading,
  description,
  children,
}: SettingGroupProps) {
  return (
    <div>
      {heading && (
        <div className="mb-3">
          <h3 className="text-[15px] font-semibold text-[var(--sat-text-primary)]">
            {heading}
          </h3>
          {description && (
            <p className="text-xs text-[var(--sat-text-muted)] mt-0.5 leading-relaxed">
              {description}
            </p>
          )}
        </div>
      )}
      <div className="divide-y divide-[var(--sat-layout-border)] overflow-hidden rounded-xl bg-[var(--sat-surface-2)]">
        {children}
      </div>
    </div>
  );
}
