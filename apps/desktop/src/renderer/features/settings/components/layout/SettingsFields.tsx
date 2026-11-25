import { Button } from "@workspace/ui/components/ui/button";
import { useMemo } from "react";
import {
  useSettingsStore,
  writeSetting,
  settingScope,
} from "../../lib/settings-data";
import type { SettingItemSpec } from "../../types";
import {
  SettingFontPicker,
  SettingColor,
  SettingDropdown,
  SettingInput,
  SettingSlider,
  SettingSpellcheckLanguages,
  SettingToggle,
} from "../controls";
import { SettingGroup } from "./SettingGroup";
import { SettingItem } from "./SettingItem";

export interface SettingsFieldsProps {
  /** Declarative item specs for the active section. */
  specs: SettingItemSpec[];
  /** Deep-search query — non-matching items are filtered out (ADR-030 §5). */
  query?: string;
}

/**
 * SettingsFields — automatic spec form renderer (ADR-030 §2). Renders
 * `SettingItemSpec[]` as Obsidian-style cards: consecutive rows under
 * one heading form a single SettingGroup; unheaded leading rows form
 * one card. Plugins describe their fields as data and get
 * zero-boilerplate UI. Also implements the panel-side deep-search
 * response: items that don't match the query are filtered out.
 */
export function SettingsFields({ specs, query = "" }: SettingsFieldsProps) {
  const q = query.trim().toLowerCase();
  const visible = specs.filter((s) =>
    typeof s.hidden === "function" ? !s.hidden() : !s.hidden,
  );
  const base = q ? visible.filter((s) => itemMatches(s, q)) : visible;
  const groups = useMemo(() => groupSpecs(base), [base]);

  return (
    <div className="space-y-6">
      {groups.map((group, i) => (
        <SettingGroup
          key={group.heading ?? `group-${i}`}
          heading={group.heading}
          description={group.headingDescription}
        >
          {group.items.map((spec, j) => (
            <SettingRow key={`g${i}-${j}`} spec={spec} query={q} />
          ))}
        </SettingGroup>
      ))}
    </div>
  );
}

interface SettingGroupDef {
  heading?: string;
  headingDescription?: string;
  items: SettingItemSpec[];
}

/**
 * Partition specs into card groups: a new heading opens a new card and
 * applies to every following item; unheaded items ride along with the
 * current group (leading unheaded items open a headerless card).
 */
function groupSpecs(specs: SettingItemSpec[]): SettingGroupDef[] {
  const groups: SettingGroupDef[] = [];
  for (const spec of specs) {
    const last = groups[groups.length - 1];
    if (spec.heading) {
      if (last?.heading === spec.heading) last.items.push(spec);
      else
        groups.push({
          heading: spec.heading,
          headingDescription: spec.headingDescription,
          items: [spec],
        });
    } else if (last) {
      last.items.push(spec);
    } else {
      groups.push({ items: [spec] });
    }
  }
  return groups;
}

/** Reactive read of a single string-keyed setting. */
function useSettingValue(key: string): unknown {
  return useSettingsStore((state) => state.values[key]);
}

function SettingRow({ spec, query }: { spec: SettingItemSpec; query: string }) {
  const value = useSettingValue(spec.key ?? "");
  const disabled =
    typeof spec.disabled === "function" ? spec.disabled() : spec.disabled;

  const commit = (next: unknown) => {
    if (spec.onChange) {
      spec.onChange(next);
    } else if (spec.key) {
      writeSetting(spec.key, next);
    }
  };

  let control: React.ReactNode = null;
  switch (spec.type) {
    case "toggle":
      control = (
        <SettingToggle
          checked={Boolean(value)}
          onCheckedChange={commit}
          disabled={disabled}
        />
      );
      break;
    case "text":
      control = (
        <SettingInput
          value={String(value ?? "")}
          onValueChange={(v) => commit(v)}
          placeholder={spec.placeholder}
          disabled={disabled}
        />
      );
      break;
    case "number":
      control = (
        <SettingInput
          type="number"
          value={String(value ?? "")}
          onValueChange={(v) => {
            const n = Number(v);
            if (!Number.isNaN(n)) commit(n);
          }}
          placeholder={spec.placeholder}
          min={spec.min}
          max={spec.max}
          step={spec.step}
          disabled={disabled}
        />
      );
      break;
    case "dropdown":
      control = (
        <SettingDropdown
          value={String(value ?? "")}
          onValueChange={(v) => commit(v)}
          options={spec.options ?? []}
          disabled={disabled}
        />
      );
      break;
    case "font":
      control = (
        <SettingFontPicker
          value={String(value ?? "")}
          onValueChange={commit}
          disabled={disabled}
          label={spec.name}
        />
      );
      break;
    case "action":
      control = (
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          onClick={() => spec.onAction?.()}
        >
          {spec.actionLabel ?? "Open"}
        </Button>
      );
      break;
    case "slider":
      control = (
        <SettingSlider
          value={Number(value ?? spec.min ?? 0)}
          onValueChange={commit}
          min={spec.min ?? 0}
          max={spec.max ?? 100}
          step={spec.step ?? 1}
          disabled={disabled}
        />
      );
      break;
    case "color":
      control = (
        <SettingColor
          value={String(value ?? "")}
          onValueChange={(v) => commit(v)}
          options={spec.options ?? []}
          disabled={disabled}
        />
      );
      break;
    case "spellcheck-languages":
      control = (
        <SettingSpellcheckLanguages
          value={Array.isArray(value) ? (value as string[]) : []}
          onValueChange={(next) => commit(next)}
          disabled={disabled}
        />
      );
      break;
  }

  return (
    <SettingItem
      scope={spec.key ? settingScope(spec.key) : undefined}
      name={highlight(spec.name, query)}
      description={
        typeof spec.description === "string" && query
          ? highlight(spec.description, query)
          : spec.description
      }
    >
      {control}
    </SettingItem>
  );
}

/** Does an item match the query? Name, description, or declared keywords. */
function itemMatches(spec: SettingItemSpec, q: string): boolean {
  if (spec.name.toLowerCase().includes(q)) return true;
  if (
    typeof spec.description === "string" &&
    spec.description.toLowerCase().includes(q)
  )
    return true;
  return (spec.keywords ?? []).some((k) => k.toLowerCase().includes(q));
}

/** Wrap matched substrings in a mark for the deep-search response (ADR-030 §5). */
function highlight(text: string, q: string): React.ReactNode {
  if (!q) return text;
  const idx = text.toLowerCase().indexOf(q);
  if (idx === -1) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="rounded-[2px] bg-[var(--sat-accent-primary)]/20 text-[var(--sat-text-primary)]">
        {text.slice(idx, idx + q.length)}
      </mark>
      {text.slice(idx + q.length)}
    </>
  );
}
