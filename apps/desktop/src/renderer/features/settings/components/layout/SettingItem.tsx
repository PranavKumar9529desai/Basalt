import { Badge } from "@workspace/ui/components/ui/badge";
import { cn } from "@workspace/ui/lib/utils";
import { createContext, useContext, useId } from "react";
import type React from "react";

/**
 * Id of the visible setting name, for controls rendered beside it: they set
 * `aria-labelledby` to it so the control's accessible name is the setting
 * name (same name screen readers and the agent bridge read).
 */
// oxlint-disable-next-line basalt/no-app-context -- local UI labelling id only; carries no app/vault data to any store consumer.
export const SettingItemLabelContext = createContext<string | undefined>(
  undefined,
);

export function useSettingItemLabel(): string | undefined {
  return useContext(SettingItemLabelContext);
}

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
/** Badge naming the tier a setting value persists in (ADR-030 §6, ADR-083). */
interface ScopeBadgeProps {
  scope: "app" | "vault";
}
/** Badge naming the tier a setting value persists in (ADR-030 §6, ADR-083). */
function ScopeBadge({ scope }: ScopeBadgeProps) {
  return (
    <Badge variant="secondary" className="shrink-0 select-none">
      {scope === "vault" ? "This vault" : "App-wide"}
    </Badge>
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
  const nameId = useId().replace(/:/g, "");
  return (
    <SettingItemLabelContext.Provider value={nameId}>
      <div
        className={cn(
          // Wrapping, not squeezing: the info column keeps a readable floor (220px)
          // and the control drops below it when the settings pane is narrow — the
          // same switch Obsidian makes with a container query, without needing a
          // container to be established.
          "flex flex-wrap items-start justify-between gap-x-4 gap-y-2 rounded-[var(--sat-radius-lg)] bg-[var(--sat-surface-2)] px-4 py-4",
          className,
        )}
      >
        <div className="flex flex-col flex-1 min-w-[220px] pr-4">
          <span
            id={nameId}
            className="sat-type-body font-normal text-[var(--sat-text-primary)] select-none"
          >
            {name}
          </span>
          {description && (
            <div className="sat-type-compact text-[var(--sat-text-muted)] mt-0.5 leading-relaxed">
              {description}
            </div>
          )}
        </div>
        <div className="flex items-center justify-end shrink-0 gap-2 min-w-0">
          {scope ? <ScopeBadge scope={scope} /> : null}
          {children}
        </div>
      </div>
    </SettingItemLabelContext.Provider>
  );
}
