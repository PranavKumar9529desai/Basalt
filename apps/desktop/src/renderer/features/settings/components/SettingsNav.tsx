import { useMemo } from "react";
import { cn } from "@workspace/ui/lib/utils";
import { Button } from "@workspace/ui/components/ui/button";
import { CORE_SPECS, specMatches } from "../lib/specs";
import { useEnabledSections } from "../lib/registry";
import { useSettingsModalStore } from "../store";
import type { SettingsGroup } from "../types";
import { SettingsSearch } from "./layout/SettingsSearch";

const GROUP_LABELS: Record<SettingsGroup, string> = {
  options: "Options",
  "core-plugins": "Core plugins",
  "community-plugins": "Community plugins",
};

const GROUP_EMPTY: Partial<Record<SettingsGroup, string>> = {
  "core-plugins": "No core plugin settings yet",
  "community-plugins": "No community plugins installed",
};

const GROUPS: SettingsGroup[] = [
  "options",
  "core-plugins",
  "community-plugins",
];

/**
 * SettingsNav — left navigation sidebar (ADR-030 §4 / spec §2).
 *
 * Renders whatever the registry currently has, grouped into OPTIONS,
 * CORE PLUGINS, and COMMUNITY PLUGINS. Each row is icon + label with an
 * active pill highlight. During search, sections that contain no
 * matching item are hidden and survivors show a match-count badge.
 */
export function SettingsNav() {
  const sections = useEnabledSections();
  const activeSection = useSettingsModalStore((s) => s.activeSection);
  const setActiveSection = useSettingsModalStore((s) => s.setActiveSection);
  const searchQuery = useSettingsModalStore((s) => s.searchQuery);
  const setSearchQuery = useSettingsModalStore((s) => s.setSearchQuery);

  const q = searchQuery.trim().toLowerCase();

  /** Per-section deep-search hit counts (label + declarative items). */
  const hitCounts = useMemo(() => {
    if (!q) return null;
    const counts = new Map<string, number>();
    for (const section of sections) {
      let n = section.label.toLowerCase().includes(q) ? 1 : 0;
      for (const spec of CORE_SPECS[section.id] ?? []) {
        if (specMatches(spec, q)) n += 1;
      }
      counts.set(section.id, n);
    }
    return counts;
  }, [q, sections]);

  return (
    <aside className="flex h-full w-[240px] shrink-0 flex-col border-r border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)]">
      <div className="px-3 pt-3">
        <SettingsSearch
          value={searchQuery}
          onChange={setSearchQuery}
          // eslint-disable-next-line jsx-a11y/no-autofocus -- Intentional: focus search when settings opens (spec §2.1)
          autoFocus
        />
      </div>
      <nav className="flex-1 overflow-y-auto px-3 pb-3">
        {GROUPS.map((group) => {
          const groupSections = sections.filter((s) => s.group === group);
          const visible = q
            ? groupSections.filter((s) => (hitCounts?.get(s.id) ?? 0) > 0)
            : groupSections;

          return (
            <div key={group} className="py-3">
              <div className="px-3 py-2 sat-type-compact font-semibold text-[var(--sat-text-muted)] select-none">
                {GROUP_LABELS[group]}
              </div>
              {visible.length === 0 ? (
                <p className="px-3 py-1 sat-type-compact italic text-[var(--sat-text-muted)]">
                  {GROUP_EMPTY[group] ?? ""}
                </p>
              ) : (
                <div className="flex flex-col gap-1">
                  {visible.map((section) => {
                    const Icon = section.icon;
                    const active = section.id === activeSection;
                    const count = hitCounts?.get(section.id) ?? 0;
                    return (
                      <Button
                        key={section.id}
                        type="button"
                        variant="sat-ghost"
                        size="xs"
                        onClick={() => setActiveSection(section.id)}
                        aria-current={active ? "true" : undefined}
                        className={cn(
                          "w-full justify-start gap-2.5 rounded-md px-2 sat-type-body font-normal",
                          active
                            ? "font-medium bg-[color-mix(in_srgb,var(--sat-text-primary)_7%,transparent)] text-[var(--sat-text-primary)]"
                            : "text-[var(--sat-text-muted)] hover:bg-[color-mix(in_srgb,var(--sat-text-primary)_6%,transparent)] hover:text-[var(--sat-text-primary)]",
                        )}
                      >
                        <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                          <Icon size={16} />
                        </span>
                        <span className="truncate">{section.label}</span>
                        {q && count > 0 && (
                          <span className="ml-auto rounded bg-[var(--sat-surface-3)] px-1.5 py-0.5 font-mono sat-type-micro text-[var(--sat-text-muted)]">
                            {count}
                          </span>
                        )}
                      </Button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>
    </aside>
  );
}
