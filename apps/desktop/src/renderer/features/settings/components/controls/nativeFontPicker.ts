/**
 * Native virtualized font picker over `mountVanillaPopover`,
 * `mountVanillaInput`, and `bindVirtualList` (`@tanstack/virtual-core`)
 * (ADR-0151). Loads system fonts lazily and supports keyboard navigation.
 */
import { createIconSvg } from "@workspace/icons";
import { expectSuccess } from "@workspace/platform";
import {
  mountVanillaButton,
  mountVanillaInput,
  mountVanillaPopover,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { bindShow, bindText } from "@workspace/ui/lib/dom-signals";
import {
  bindVirtualList,
  type VirtualListHandle,
} from "@workspace/ui/lib/dom-signals-virtual";
import { cn } from "@workspace/ui/lib/utils";
import { DisposableStore, computed, signal } from "@workspace/utils/pure";
import { getViewEndpoints } from "@workspace/views";
import type { NativeControlHandle } from "./nativeControls";

export interface NativeFontPickerOptions {
  value: string;
  label?: string;
  disabled?: boolean;
  container?: HTMLElement;
  loadFonts?: () => Promise<string[]>;
  onValueChange: (value: string) => void;
}

function defaultLoadSystemFonts(): Promise<string[]> {
  return getViewEndpoints().queries.get_system_fonts().then(expectSuccess);
}

export function mountSettingFontPicker(
  options: NativeFontPickerOptions,
): NativeControlHandle<string> {
  const disposables = new DisposableStore();
  const label = options.label ?? "Font";
  const valueSig = signal(options.value);
  const fontsSig = signal<string[] | null>(null);
  const loadErrorSig = signal(false);
  const querySig = signal("");
  const activeIndexSig = signal(0);
  let open = false;
  let fontsRequested = false;
  let disposed = false;
  let contentDisposables: DisposableStore | null = null;
  let virtualList: VirtualListHandle | null = null;

  const filteredOptions = computed(() => {
    const fonts = fontsSig.get();
    const query = querySig.get().trim().toLowerCase();
    const current = valueSig.get();
    const matching = (fonts ?? []).filter((family) =>
      family.toLowerCase().includes(query),
    );
    const unavailable =
      current && (!fonts || !fonts.includes(current))
        ? [{ label: `Unavailable: ${current}`, value: current }]
        : [];
    return [
      { label: "Default", value: "" },
      ...unavailable,
      ...matching.map((family) => ({ label: family, value: family })),
    ];
  });

  const currentLabel = computed(() => {
    const current = valueSig.get();
    const fonts = fontsSig.get();
    if (current === "") return "Default";
    return fonts && fonts.includes(current)
      ? current
      : `Unavailable: ${current}`;
  });

  const triggerEl = document.createElement("button");
  triggerEl.type = "button";
  const labelSpan = document.createElement("span");
  labelSpan.className = "truncate";
  const chevron = createIconSvg("chevron-down", {
    size: 12,
    className: "shrink-0",
  });
  triggerEl.append(labelSpan);
  if (chevron) triggerEl.append(chevron);
  bindText(labelSpan, currentLabel, disposables);

  const ensureFontsLoaded = () => {
    if (fontsRequested) return;
    fontsRequested = true;
    const loader = options.loadFonts ?? defaultLoadSystemFonts;
    void loader().then(
      (result) => {
        if (!disposed) fontsSig.set(result);
      },
      () => {
        if (!disposed) loadErrorSig.set(true);
      },
    );
  };

  const cleanupContent = () => {
    virtualList?.dispose();
    virtualList = null;
    contentDisposables?.dispose();
    contentDisposables = null;
  };

  const popover = mountVanillaPopover({
    triggerEl,
    ariaLabel: label,
    open: false,
    align: "end",
    container: options.container,
    triggerClassName:
      "flex h-[30px] min-w-[180px] cursor-pointer items-center justify-between gap-2 rounded-[6px] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-2 sat-type-body text-[var(--sat-text-primary)] outline-hidden hover:bg-[var(--sat-surface-2)] disabled:cursor-not-allowed disabled:opacity-50",
    className:
      "z-50 w-80 rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-2 shadow-[var(--sat-shadow-lg)] outline-hidden",
    onOpenChange: (nextOpen) => {
      open = nextOpen;
      if (nextOpen) ensureFontsLoaded();
      popover.setOpen(nextOpen);
    },
    onContentChange: (content) => {
      cleanupContent();
      if (!content) return;
      const store = new DisposableStore();
      contentDisposables = store;
      const choose = (nextValue: string) => {
        valueSig.set(nextValue);
        options.onValueChange(nextValue);
        open = false;
        querySig.set("");
        activeIndexSig.set(0);
        popover.setOpen(false);
      };

      const searchControl = mountVanillaInput({
        ariaLabel: "Search installed fonts",
        value: querySig.get(),
        className:
          "mb-2 h-8 w-full rounded-[6px] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-2 sat-type-body text-[var(--sat-text-primary)] placeholder:text-[var(--sat-text-muted)] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)]",
        attributes: { placeholder: "Search installed fonts..." },
        onValueChange: (nextQuery) => {
          querySig.set(nextQuery);
          activeIndexSig.set(0);
          searchControl.update({ value: nextQuery });
          virtualList?.refresh();
        },
      });
      store.add(() => searchControl.destroy());
      const searchEl = searchControl.element as HTMLInputElement;

      const listEl = document.createElement("div");
      listEl.setAttribute("role", "listbox");
      listEl.setAttribute("aria-label", `${label} choices`);
      listEl.className =
        "h-64 min-w-0 overflow-auto rounded-[6px] border border-[var(--sat-layout-border)]";
      const innerEl = document.createElement("div");
      innerEl.style.position = "relative";
      listEl.appendChild(innerEl);

      const statusEl = document.createElement("p");
      statusEl.className = "mt-1 sat-type-compact text-[var(--sat-text-muted)]";
      bindText(
        statusEl,
        () => {
          if (loadErrorSig.get()) return "Unable to load installed fonts";
          const fonts = fontsSig.get();
          return fonts !== null && fonts.length === 0
            ? "No installed fonts found"
            : "";
        },
        store,
      );
      bindShow(
        statusEl,
        () => loadErrorSig.get() || fontsSig.get()?.length === 0,
        store,
      );

      content.append(searchEl, listEl, statusEl);

      const listCount = computed(() => filteredOptions.get().length);
      const optionButtons = new Map<
        HTMLElement,
        { button: ReturnType<typeof mountVanillaButton>; index: number }
      >();

      virtualList = bindVirtualList({
        scrollEl: listEl,
        innerEl,
        count: listCount,
        estimateSize: () => 32,
        overscan: 6,
        initialRect: { width: 300, height: 256 },
        getItemKey: (index) => {
          const opt = filteredOptions.get()[index];
          return opt ? `${opt.value}:${opt.label}` : index;
        },
        createRow: (item) => {
          const opt = filteredOptions.get()[item.index];
          const isSelected = opt?.value === valueSig.get();
          const isActive = item.index === activeIndexSig.get();
          const btn = mountVanillaButton({
            type: "button",
            className: cn(
              "absolute left-0 top-0 flex h-8 w-full items-center justify-start px-2 text-left sat-type-body text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-2)]",
              isActive && "bg-[var(--sat-surface-2)]",
            ),
            attributes: {
              role: "option",
              tabindex: -1,
              "aria-selected": isSelected,
            },
            onClick: () => {
              const idx = optionButtons.get(btn.element)?.index ?? item.index;
              const currentOpt = filteredOptions.get()[idx];
              if (currentOpt) choose(currentOpt.value);
            },
          });
          const textSpan = document.createElement("span");
          textSpan.className = "truncate";
          textSpan.textContent = opt?.label ?? "";
          btn.element.appendChild(textSpan);
          store.addEventListener(btn.element, "mousemove", () => {
            const idx = optionButtons.get(btn.element)?.index ?? item.index;
            activeIndexSig.set(idx);
          });
          optionButtons.set(btn.element, { button: btn, index: item.index });
          return btn.element;
        },
        updateRow: (el, item) => {
          const rec = optionButtons.get(el);
          if (!rec) return;
          rec.index = item.index;
          const opt = filteredOptions.get()[item.index];
          const span = el.querySelector("span");
          if (span && span.textContent !== (opt?.label ?? "")) {
            span.textContent = opt?.label ?? "";
          }
          el.setAttribute("aria-selected", String(opt?.value === valueSig.get()));
          el.classList.toggle(
            "bg-[var(--sat-surface-2)]",
            item.index === activeIndexSig.get(),
          );
        },
        destroyRow: (el) => {
          const rec = optionButtons.get(el);
          if (rec) {
            rec.button.destroy();
            optionButtons.delete(el);
          }
        },
        disposables: store,
      });

      store.addEventListener(searchEl, "keydown", (event) => {
        const keyEvent = event as KeyboardEvent;
        if (keyEvent.key === "Escape") {
          keyEvent.preventDefault();
          open = false;
          popover.setOpen(false);
          triggerEl.focus();
        } else if (keyEvent.key === "ArrowDown" || keyEvent.key === "ArrowUp") {
          keyEvent.preventDefault();
          const opts = filteredOptions.get();
          const dir = keyEvent.key === "ArrowDown" ? 1 : -1;
          const next = Math.max(
            0,
            Math.min(opts.length - 1, activeIndexSig.get() + dir),
          );
          activeIndexSig.set(next);
          virtualList?.scrollToIndex(next);
          virtualList?.refresh();
        } else if (keyEvent.key === "Enter") {
          keyEvent.preventDefault();
          const opt = filteredOptions.get()[activeIndexSig.get()];
          if (opt) choose(opt.value);
        }
      });

      queueMicrotask(() => {
        if (!disposed && open) searchEl.focus();
      });
    },
  });

  if (options.disabled) triggerEl.disabled = true;

  return {
    element: triggerEl,
    setValue(value) {
      valueSig.set(value);
    },
    setDisabled(disabled) {
      triggerEl.disabled = disabled;
    },
    destroy() {
      disposed = true;
      cleanupContent();
      disposables.dispose();
      popover.destroy();
    },
  };
}
