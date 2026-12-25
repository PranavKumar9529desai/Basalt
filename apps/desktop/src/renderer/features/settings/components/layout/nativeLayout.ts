/**
 * Native Vanilla TS + Signal settings layout builders (ADR-0151).
 * Renders groups, rows, search highlights, and spec forms once and updates
 * controls in place via signals so focus is preserved during edits and
 * live filtering.
 */
import { createSpellcheck } from "@workspace/platform";
import { mountVanillaButton } from "@workspace/ui/components/ui/vanilla-primitive";
import { bindShow } from "@workspace/ui/lib/dom-signals";
import { cn } from "@workspace/ui/lib/utils";
import {
  DisposableStore,
  effect,
  signal,
  type ReadonlySignal,
  type Signal,
} from "@workspace/utils/pure";
import { getViewEndpoints } from "@workspace/views";
import {
  settingScope,
  useSettingsStore,
  writeSetting,
} from "../../lib/settings-data";
import type { SettingItemSpec } from "../../types";
import {
  mountSettingColor,
  mountSettingDropdown,
  mountSettingFontPicker,
  mountSettingInput,
  mountSettingSlider,
  mountSettingSpellcheckLanguages,
  mountSettingToggle,
  type NativeControlHandle,
} from "../controls/nativeControls";

function nextSettingNameId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `setting-name-${crypto.randomUUID()}`;
  }
  return `setting-name-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function appendHighlightedText(
  target: HTMLElement,
  text: string,
  query: string,
): void {
  target.replaceChildren();
  const q = query.trim().toLowerCase();
  if (!q) {
    target.textContent = text;
    return;
  }
  const idx = text.toLowerCase().indexOf(q);
  if (idx === -1) {
    target.textContent = text;
    return;
  }
  if (idx > 0) target.appendChild(document.createTextNode(text.slice(0, idx)));
  const mark = document.createElement("mark");
  mark.className =
    "rounded-[2px] bg-[var(--sat-accent-primary)]/20 text-[var(--sat-text-primary)]";
  mark.textContent = text.slice(idx, idx + q.length);
  target.appendChild(mark);
  if (idx + q.length < text.length) {
    target.appendChild(document.createTextNode(text.slice(idx + q.length)));
  }
}

export function settingSpecMatchesQuery(
  spec: SettingItemSpec,
  rawQuery: string,
): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  if (spec.name.toLowerCase().includes(q)) return true;
  if (
    typeof spec.description === "string" &&
    spec.description.toLowerCase().includes(q)
  ) {
    return true;
  }
  return (spec.keywords ?? []).some((k) => k.toLowerCase().includes(q));
}

export interface NativeSettingsFieldsOptions {
  specs: readonly SettingItemSpec[];
  query: ReadonlySignal<string>;
  /** Optional override for isolated tests; defaults to host settings projection. */
  values?: ReadonlySignal<Readonly<Record<string, unknown>>>;
  onWrite?: (key: string, value: unknown) => void;
  loadFonts?: () => Promise<string[]>;
  container?: HTMLElement;
}

export interface NativeSettingsFieldsHandle {
  readonly element: HTMLDivElement;
  readonly disposables: DisposableStore;
  destroy(): void;
}

interface SettingGroupDef {
  heading?: string;
  headingDescription?: string;
  items: SettingItemSpec[];
}

function groupSpecs(specs: readonly SettingItemSpec[]): SettingGroupDef[] {
  const groups: SettingGroupDef[] = [];
  for (const spec of specs) {
    const last = groups[groups.length - 1];
    if (spec.heading) {
      if (last?.heading === spec.heading) last.items.push(spec);
      else {
        groups.push({
          heading: spec.heading,
          headingDescription: spec.headingDescription,
          items: [spec],
        });
      }
    } else if (last) {
      last.items.push(spec);
    } else {
      groups.push({ items: [spec] });
    }
  }
  return groups;
}

function createScopeBadge(scope: "app" | "vault"): HTMLSpanElement {
  const badge = document.createElement("span");
  badge.className =
    "shrink-0 select-none rounded-[var(--sat-radius-sm)] bg-[var(--sat-surface-3)] px-1.5 py-0.5 sat-type-label text-[var(--sat-text-secondary)]";
  badge.textContent = scope === "vault" ? "This vault" : "App-wide";
  return badge;
}

function createStoreValuesSignal(
  disposables: DisposableStore,
): Signal<Readonly<Record<string, unknown>>> {
  const valuesSig = signal<Readonly<Record<string, unknown>>>(
    useSettingsStore.getState().values,
  );
  const unsubscribe = useSettingsStore.subscribe((state) => {
    valuesSig.set(state.values);
  });
  disposables.add(unsubscribe);
  return valuesSig;
}

export function mountSettingsFields(
  options: NativeSettingsFieldsOptions,
): NativeSettingsFieldsHandle {
  const disposables = new DisposableStore();
  const root = document.createElement("div");
  root.className = "space-y-6";

  const valuesSig = options.values ?? createStoreValuesSignal(disposables);
  const write = options.onWrite ?? writeSetting;

  const groups = groupSpecs(options.specs);
  for (const group of groups) {
    const groupEl = document.createElement("div");
    if (group.heading) {
      const header = document.createElement("div");
      header.className = "mb-3";
      const h3 = document.createElement("h3");
      h3.className = "sat-type-title font-semibold text-[var(--sat-text-primary)]";
      h3.textContent = group.heading;
      header.appendChild(h3);
      if (group.headingDescription) {
        const desc = document.createElement("p");
        desc.className =
          "sat-type-compact text-[var(--sat-text-muted)] mt-0.5 leading-relaxed";
        desc.textContent = group.headingDescription;
        header.appendChild(desc);
      }
      groupEl.appendChild(header);
    }

    const listEl = document.createElement("div");
    listEl.className = "space-y-2";
    const rowVisibleSignals: Array<() => boolean> = [];

    for (const spec of group.items) {
      const nameId = nextSettingNameId();

      const row = document.createElement("div");
      row.className = cn(
        "flex flex-wrap items-start justify-between gap-x-4 gap-y-2 rounded-[var(--sat-radius-lg)] bg-[var(--sat-surface-2)] px-4 py-4",
      );
      if (spec.key) row.dataset.settingKey = spec.key;

      const info = document.createElement("div");
      info.className = "flex flex-col flex-1 min-w-[220px] pr-4";

      const nameEl = document.createElement("span");
      nameEl.id = nameId;
      nameEl.className =
        "sat-type-body font-normal text-[var(--sat-text-primary)] select-none";
      info.appendChild(nameEl);

      let descEl: HTMLDivElement | null = null;
      if (typeof spec.description === "string") {
        descEl = document.createElement("div");
        descEl.className =
          "sat-type-compact text-[var(--sat-text-muted)] mt-0.5 leading-relaxed";
        info.appendChild(descEl);
      }

      const controlWrap = document.createElement("div");
      controlWrap.className =
        "flex items-center justify-end shrink-0 gap-2 min-w-0";
      if (spec.key) {
        const scope = settingScope(spec.key);
        if (scope) controlWrap.appendChild(createScopeBadge(scope));
      }

      const isDisabled = () =>
        Boolean(
          typeof spec.disabled === "function" ? spec.disabled() : spec.disabled,
        );
      const isHidden = () =>
        Boolean(
          typeof spec.hidden === "function" ? spec.hidden() : spec.hidden,
        );

      const commit = (next: unknown) => {
        if (spec.onChange) spec.onChange(next);
        else if (spec.key) write(spec.key, next);
      };

      const initialVal = spec.key ? valuesSig.get()[spec.key] : undefined;
      let handle: NativeControlHandle<never> | null = null;
      let syncValue: ((val: unknown) => void) | null = null;
      let syncDisabled: ((disabled: boolean) => void) | null = null;

      switch (spec.type) {
        case "toggle": {
          const ctrl = mountSettingToggle({
            checked: Boolean(initialVal),
            disabled: isDisabled(),
            ariaLabelledBy: nameId,
            onCheckedChange: (checked) => commit(checked),
          });
          handle = ctrl as unknown as NativeControlHandle<never>;
          syncValue = (val) => ctrl.setValue(Boolean(val));
          syncDisabled = (d) => ctrl.setDisabled(d);
          controlWrap.appendChild(ctrl.element);
          break;
        }
        case "text": {
          const ctrl = mountSettingInput({
            value: String(initialVal ?? ""),
            placeholder: spec.placeholder,
            disabled: isDisabled(),
            ariaLabelledBy: nameId,
            onValueChange: (v) => commit(v),
          });
          handle = ctrl as unknown as NativeControlHandle<never>;
          syncValue = (val) => ctrl.setValue(String(val ?? ""));
          syncDisabled = (d) => ctrl.setDisabled(d);
          controlWrap.appendChild(ctrl.element);
          break;
        }
        case "number": {
          const ctrl = mountSettingInput({
            type: "number",
            value: String(initialVal ?? ""),
            placeholder: spec.placeholder,
            min: spec.min,
            max: spec.max,
            step: spec.step,
            disabled: isDisabled(),
            ariaLabelledBy: nameId,
            onValueChange: (v) => {
              const n = Number(v);
              if (!Number.isNaN(n)) commit(n);
            },
          });
          handle = ctrl as unknown as NativeControlHandle<never>;
          syncValue = (val) => ctrl.setValue(String(val ?? ""));
          syncDisabled = (d) => ctrl.setDisabled(d);
          controlWrap.appendChild(ctrl.element);
          break;
        }
        case "dropdown": {
          const ctrl = mountSettingDropdown({
            value: String(initialVal ?? ""),
            options: spec.options ?? [],
            disabled: isDisabled(),
            ariaLabelledBy: nameId,
            container: options.container,
            onValueChange: (v) => commit(v),
          });
          handle = ctrl as unknown as NativeControlHandle<never>;
          syncValue = (val) => ctrl.setValue(String(val ?? ""));
          syncDisabled = (d) => ctrl.setDisabled(d);
          controlWrap.appendChild(ctrl.element);
          break;
        }
        case "font": {
          const ctrl = mountSettingFontPicker({
            value: String(initialVal ?? ""),
            label: spec.name,
            disabled: isDisabled(),
            container: options.container,
            loadFonts: options.loadFonts,
            onValueChange: (v) => commit(v),
          });
          handle = ctrl as unknown as NativeControlHandle<never>;
          syncValue = (val) => ctrl.setValue(String(val ?? ""));
          syncDisabled = (d) => ctrl.setDisabled(d);
          controlWrap.appendChild(ctrl.element);
          break;
        }
        case "action": {
          const btn = mountVanillaButton({
            type: "button",
            disabled: isDisabled(),
            className:
              "inline-flex h-[30px] cursor-pointer items-center justify-center rounded-[6px] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-3 sat-type-compact font-medium text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)] disabled:cursor-not-allowed disabled:opacity-50",
            onClick: () => spec.onAction?.(),
          });
          btn.element.textContent = spec.actionLabel ?? "Open";
          disposables.add(() => btn.destroy());
          syncDisabled = (d) => btn.update({ disabled: d });
          controlWrap.appendChild(btn.element);
          break;
        }
        case "slider": {
          const ctrl = mountSettingSlider({
            value: Number(initialVal ?? spec.min ?? 0),
            min: spec.min ?? 0,
            max: spec.max ?? 100,
            step: spec.step ?? 1,
            disabled: isDisabled(),
            ariaLabelledBy: nameId,
            onValueChange: (v) => commit(v),
          });
          handle = ctrl as unknown as NativeControlHandle<never>;
          syncValue = (val) => ctrl.setValue(Number(val ?? spec.min ?? 0));
          syncDisabled = (d) => ctrl.setDisabled(d);
          controlWrap.appendChild(ctrl.element);
          break;
        }
        case "color": {
          const ctrl = mountSettingColor({
            value: String(initialVal ?? ""),
            options: spec.options ?? [],
            disabled: isDisabled(),
            onValueChange: (v) => commit(v),
          });
          handle = ctrl as unknown as NativeControlHandle<never>;
          syncValue = (val) => ctrl.setValue(String(val ?? ""));
          syncDisabled = (d) => ctrl.setDisabled(d);
          controlWrap.appendChild(ctrl.element);
          break;
        }
        case "spellcheck-languages": {
          const ctrl = mountSettingSpellcheckLanguages({
            value: Array.isArray(initialVal) ? (initialVal as string[]) : [],
            disabled: isDisabled(),
            container: options.container,
            loadLanguages: () => createSpellcheck(getViewEndpoints()).getLanguages(),
            setLanguages: (next) =>
              createSpellcheck(getViewEndpoints()).setLanguages(next),
            onValueChange: (next) => commit(next),
          });
          handle = ctrl as unknown as NativeControlHandle<never>;
          syncValue = (val) =>
            ctrl.setValue(Array.isArray(val) ? (val as string[]) : []);
          syncDisabled = (d) => ctrl.setDisabled(d);
          controlWrap.appendChild(ctrl.element);
          break;
        }
      }

      if (handle) disposables.add(() => handle.destroy());

      if (spec.key && syncValue) {
        const key = spec.key;
        const valEffect = effect(() => {
          syncValue(valuesSig.get()[key]);
        });
        disposables.add(() => valEffect.dispose());
      }

      if (syncDisabled) {
        const disabledEffect = effect(() => {
          void valuesSig.get();
          syncDisabled(isDisabled());
        });
        disposables.add(() => disabledEffect.dispose());
      }

      const highlightEffect = effect(() => {
        const q = options.query.get();
        appendHighlightedText(nameEl, spec.name, q);
        if (descEl && typeof spec.description === "string") {
          appendHighlightedText(descEl, spec.description, q);
        }
      });
      disposables.add(() => highlightEffect.dispose());

      const isVisible = () =>
        !isHidden() && settingSpecMatchesQuery(spec, options.query.get());
      rowVisibleSignals.push(isVisible);
      bindShow(row, isVisible, disposables);

      row.append(info, controlWrap);
      listEl.appendChild(row);
    }

    bindShow(
      groupEl,
      () => rowVisibleSignals.some((check) => check()),
      disposables,
    );
    groupEl.appendChild(listEl);
    root.appendChild(groupEl);
  }

  return {
    element: root,
    disposables,
    destroy() {
      disposables.dispose();
      root.remove();
    },
  };
}
