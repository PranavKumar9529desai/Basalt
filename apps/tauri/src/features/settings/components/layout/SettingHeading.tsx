export interface SettingHeadingProps {
  title: string;
  description?: React.ReactNode;
}

/**
 * SettingHeading — sub-section divider (ADR-037 §3.2). Sits above a
 * SettingGroup card, partitioning a long settings page into readable
 * clusters ("Account", "Advanced"). Same scale as the page title, per
 * Obsidian's settings typography.
 */
export function SettingHeading({ title, description }: SettingHeadingProps) {
  return (
    <div className="mb-3">
      <h3 className="text-[15px] font-semibold text-[var(--sat-text-primary)]">
        {title}
      </h3>
      {description && (
        <p className="text-xs text-[var(--sat-text-muted)] mt-0.5 leading-relaxed">
          {description}
        </p>
      )}
    </div>
  );
}
