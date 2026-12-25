/**
 * Native multi-select spellcheck language picker over `mountVanillaPopover`,
 * `mountVanillaInput`, and `mountVanillaCheckbox` (ADR-0151).
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaCheckbox,
  mountVanillaInput,
  mountVanillaPopover,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { bindText } from "@workspace/ui/lib/dom-signals";
import { DisposableStore, computed, signal } from "@workspace/utils/pure";
import type { NativeControlHandle } from "./nativeControls";

export interface NativeSpellcheckLanguagesOptions {
  value: readonly string[];
  disabled?: boolean;
  container?: HTMLElement;
  loadLanguages: () => Promise<{ available: string[]; active: string[] }>;
  setLanguages: (next: string[]) => Promise<string[]>;
  onValueChange: (next: string[]) => void;
}

export function mountSettingSpellcheckLanguages(
  options: NativeSpellcheckLanguagesOptions,
): NativeControlHandle<readonly string[]> {
  const disposables = new DisposableStore();
  const valueSig = signal<readonly string[]>(options.value);
  const availableSig = signal<string[]>([]);
  const activeSig = signal<string[]>([]);
  const filterSig = signal("");
  let disabled = Boolean(options.disabled);
  let disposed = false;
  let contentDisposables: DisposableStore | null = null;

  const selectedSig = computed(() => {
    const val = valueSig.get();
    return val.length > 0 ? val : activeSig.get();
  });

  const summarySig = computed(() => {
    const val = valueSig.get();
    const sel = selectedSig.get();
    if (sel.length === 0) return "System default";
    return val.length === 0
      ? `System default (${sel.join(", ")})`
      : sel.join(", ");
  });

  const triggerEl = document.createElement("button");
  triggerEl.type = "button";
  const summarySpan = document.createElement("span");
  summarySpan.className = "truncate sat-type-compact";
  const chevron = createIconSvg("chevron-down", {
    size: 12,
    className: "shrink-0",
  });
  triggerEl.append(summarySpan);
  if (chevron) triggerEl.append(chevron);
  bindText(summarySpan, summarySig, disposables);

  const syncDisabled = () => {
    triggerEl.disabled = disabled || availableSig.get().length === 0;
  };
  syncDisabled();

  void options.loadLanguages().then((info) => {
    if (disposed) return;
    availableSig.set(info.available);
    activeSig.set(info.active);
    syncDisabled();
  });

  const teardownContent = () => {
    contentDisposables?.dispose();
    contentDisposables = null;
  };

  const popover = mountVanillaPopover({
    triggerEl,
    ariaLabel: "Spellcheck languages",
    align: "end",
    container: options.container,
    triggerClassName:
      "flex h-[30px] min-w-[160px] cursor-pointer items-center justify-between gap-2 rounded-[6px] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-2 text-[var(--sat-text-primary)] disabled:cursor-not-allowed disabled:opacity-50",
    className:
      "z-50 w-[240px] rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-2 shadow-[var(--sat-shadow-lg)] outline-hidden",
    onContentChange: (content) => {
      teardownContent();
      if (!content) return;
      const store = new DisposableStore();
      contentDisposables = store;

      const filterInput = mountVanillaInput({
        ariaLabel: "Filter spellcheck languages",
        value: filterSig.get(),
        className:
          "mb-2 h-8 w-full rounded-[6px] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-2 sat-type-compact text-[var(--sat-text-primary)] placeholder:text-[var(--sat-text-muted)] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)]",
        attributes: { placeholder: "Filter languages...", spellcheck: false },
        onValueChange: (next) => {
          filterSig.set(next);
          filterInput.update({ value: next });
          renderList();
        },
      });
      store.add(() => filterInput.destroy());

      const listEl = document.createElement("div");
      listEl.className = "max-h-[220px] space-y-1 overflow-y-auto pr-1";
      const checkboxes: Array<{
        lang: string;
        control: ReturnType<typeof mountVanillaCheckbox>;
      }> = [];

      const renderList = () => {
        for (const entry of checkboxes) entry.control.destroy();
        checkboxes.length = 0;
        listEl.replaceChildren();
        const q = filterSig.get().trim().toLowerCase();
        const items = q
          ? availableSig.get().filter((lang) => lang.toLowerCase().includes(q))
          : availableSig.get();
        const sel = selectedSig.get();
        if (items.length === 0) {
          const empty = document.createElement("div");
          empty.className =
            "px-2 py-1 sat-type-compact text-[var(--sat-text-muted)]";
          empty.textContent = "No matching languages";
          listEl.appendChild(empty);
          return;
        }
        for (const lang of items) {
          const label = document.createElement("label");
          label.className =
            "flex cursor-pointer items-center gap-2 rounded-[var(--sat-radius-sm)] px-2 py-1 sat-type-compact font-normal hover:bg-[var(--sat-surface-2)]";
          const cb = mountVanillaCheckbox({
            ariaLabel: `Use ${lang} for spellcheck`,
            checked: sel.includes(lang),
            onCheckedChange: () => {
              const currentSel = selectedSig.get();
              const next = currentSel.includes(lang)
                ? currentSel.filter((item) => item !== lang)
                : [...currentSel, lang];
              valueSig.set(next);
              options.onValueChange(next);
              for (const entry of checkboxes) {
                entry.control.update({ checked: next.includes(entry.lang) });
              }
              void options.setLanguages(next).then((applied) => {
                if (!disposed && applied.length > 0) activeSig.set(applied);
              });
            },
          });
          checkboxes.push({ lang, control: cb });
          const text = document.createElement("span");
          text.className = "text-[var(--sat-text-primary)]";
          text.textContent = lang;
          label.append(cb.element, text);
          listEl.appendChild(label);
        }
      };
      store.add(() => {
        for (const entry of checkboxes) entry.control.destroy();
        checkboxes.length = 0;
      });
      renderList();
      content.append(filterInput.element, listEl);
    },
  });

  return {
    element: triggerEl,
    setValue(value) {
      valueSig.set(value);
    },
    setDisabled(nextDisabled) {
      disabled = nextDisabled;
      syncDisabled();
    },
    destroy() {
      disposed = true;
      teardownContent();
      disposables.dispose();
      popover.destroy();
    },
  };
}
