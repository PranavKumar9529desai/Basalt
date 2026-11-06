import { Suspense } from "react";
import { ScrollArea } from "@workspace/ui/components/ui/scroll-area";
import { useEnabledSections } from "../lib/registry";
import { useSettingsModalStore } from "../store";
import { SettingsFields } from "./layout/SettingsFields";

import { useShallow } from "zustand/react/shallow";
/**
 * SettingsContent — right content column (ADR-030 §3 / spec §3).
 *
 * Owns the section header (title + description); the body comes from
 * either a custom `component` (Hotkeys, plugin managers) or the
 * declarative `specs` rendered by SettingsFields. Items are filtered
 * live by the nav's deep-search query.
 */
export function SettingsContent() {
  const { activeSection, searchQuery } = useSettingsModalStore(
    useShallow((s) => ({
      activeSection: s.activeSection,
      searchQuery: s.searchQuery,
    })),
  );
  const sections = useEnabledSections();
  const section =
    sections.find((s) => s.id === activeSection) ??
    sections.find((s) => s.id === "general");

  if (!section) return null;

  const Component = section.component;

  return (
    <ScrollArea className="h-full flex-1 bg-[var(--sat-surface-1)]">
      <div className="mx-auto max-w-[700px] px-10 pt-12 pb-16">
        <h2 className="sat-type-title font-semibold text-[var(--sat-text-primary)]">
          {section.label}
        </h2>
        {section.description && (
          <p className="mt-1.5 sat-type-compact leading-relaxed text-[var(--sat-text-muted)]">
            {section.description}
          </p>
        )}
        <div className="mt-6">
          {Component ? (
            <Suspense fallback={null}>
              <Component />
            </Suspense>
          ) : section.specs ? (
            <SettingsFields specs={section.specs} query={searchQuery} />
          ) : (
            <p className="sat-type-compact text-[var(--sat-text-muted)]">
              No settings for this section yet.
            </p>
          )}
        </div>
      </div>
    </ScrollArea>
  );
}
