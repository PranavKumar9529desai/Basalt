/**
 * Imperative row builders for the native graph settings panel (ADR-0151).
 * Uses `mountVanillaButton`, `mountVanillaInput`, and `mountVanillaToggle`
 * for agent-legible controls, plus pure `@workspace/icons` SVG glyphs.
 * Slider rows temporarily use native `<input type="range">` until
 * `packages/ui` ships a `mountVanillaSlider` primitive.
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaInput,
  mountVanillaToggle,
  type VanillaControl,
  type VanillaInputOptions,
  type VanillaToggleOptions,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";
import type { GraphColorGroup } from "../types";

export interface ToggleRowHandle {
  readonly element: HTMLElement;
  setChecked(checked: boolean): void;
  destroy(): void;
}

export interface SliderRowHandle {
  readonly element: HTMLDivElement;
  setValue(value: number): void;
  destroy(): void;
}

export interface ColorGroupRowHandle {
  readonly element: HTMLDivElement;
  update(group: GraphColorGroup, index: number): void;
  destroy(): void;
}

export interface SectionHandle {
  readonly element: HTMLDivElement;
  readonly panel: HTMLDivElement;
  setOpen(open: boolean): void;
  destroy(): void;
}

const SECTION_TRIGGER_CLASS =
  "flex w-full items-center justify-between px-3 py-2 sat-type-compact font-medium text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-2)]/60 cursor-pointer select-none text-left";

const TOGGLE_CLASS =
  "relative inline-flex h-[18px] w-[30px] shrink-0 items-center rounded-full border border-[var(--sat-layout-border)] bg-[var(--sat-surface-3)] transition-colors cursor-pointer data-[pressed]:border-[var(--sat-accent-fill)] data-[pressed]:bg-[var(--sat-accent-fill)]";

const COMPACT_INPUT_CLASS =
  "h-6 flex-1 min-w-0 rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-2 sat-type-compact text-[var(--sat-text-primary)] outline-none placeholder:text-[var(--sat-text-muted)] focus:border-[var(--sat-accent-primary)]";

const ICON_BTN_CLASS =
  "inline-flex size-6 shrink-0 items-center justify-center rounded-[var(--sat-radius-md)] text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] cursor-pointer";

export function createSection(
  id: string,
  title: string,
  defaultOpen: boolean,
): SectionHandle {
  let open = defaultOpen;
  const wrapper = document.createElement("div");
  wrapper.className = "border-b border-[var(--sat-layout-border)] last:border-b-0";

  const panelId = `graph-controls-panel-${id}`;
  const panel = document.createElement("div");
  panel.id = panelId;
  panel.setAttribute("role", "region");
  panel.setAttribute("aria-label", title);
  panel.className = "px-3 pb-2.5";
  panel.hidden = !open;

  const trigger = mountVanillaButton({
    type: "button",
    ariaLabel: title,
    className: SECTION_TRIGGER_CLASS,
    attributes: {
      "aria-expanded": open,
      "aria-controls": panelId,
    },
    onClick: () => {
      open = !open;
      sync();
    },
  });
  trigger.element.textContent = title;

  const sync = (): void => {
    panel.hidden = !open;
    trigger.setAttributes({
      "aria-expanded": open,
      "aria-controls": panelId,
    });
  };

  wrapper.append(trigger.element, panel);

  return {
    element: wrapper,
    panel,
    setOpen(next) {
      open = next;
      sync();
    },
    destroy() {
      trigger.destroy();
    },
  };
}

export function createToggleRow(
  labelText: string,
  initialChecked: boolean,
  onToggle: (next: boolean) => void,
): ToggleRowHandle {
  const row = document.createElement("label");
  row.className =
    "flex items-center gap-2 py-1.5 sat-type-compact font-normal text-[var(--sat-text-primary)] cursor-pointer select-none";

  const toggle: VanillaControl<VanillaToggleOptions> = mountVanillaToggle({
    ariaLabel: labelText,
    pressed: initialChecked,
    className: TOGGLE_CLASS,
    onPressedChange: (pressed) => {
      onToggle(pressed);
    },
  });

  const thumb = document.createElement("span");
  thumb.setAttribute("aria-hidden", "true");
  thumb.className =
    "pointer-events-none block size-3 rounded-full bg-[var(--sat-text-muted)] transition-transform";
  toggle.element.appendChild(thumb);

  const syncThumb = (checked: boolean): void => {
    thumb.style.transform = checked ? "translateX(15px)" : "translateX(3px)";
    thumb.style.backgroundColor = checked
      ? "var(--sat-surface-1)"
      : "var(--sat-text-muted)";
  };
  syncThumb(initialChecked);

  const text = document.createElement("span");
  text.textContent = labelText;
  row.append(toggle.element, text);

  return {
    element: row,
    setChecked(checked) {
      toggle.update({ pressed: checked });
      syncThumb(checked);
    },
    destroy() {
      toggle.destroy();
    },
  };
}

export function createSliderRow(
  disposables: DisposableStore,
  options: {
    label: string;
    value: number;
    min: number;
    max: number;
    step: number;
    format?: (value: number) => string;
    onChange: (value: number) => void;
  },
): SliderRowHandle {
  const row = document.createElement("div");
  row.className =
    "flex items-center gap-2 py-1.5 sat-type-compact text-[var(--sat-text-primary)]";

  const label = document.createElement("span");
  label.className = "shrink-0";
  label.textContent = options.label;

  const slider = document.createElement("input");
  slider.type = "range";
  slider.min = String(options.min);
  slider.max = String(options.max);
  slider.step = String(options.step);
  slider.value = String(options.value);
  slider.setAttribute("aria-label", options.label);
  slider.className = "flex-1 min-w-0 cursor-pointer accent-[var(--sat-accent-fill)]";

  const valueEl = document.createElement("span");
  valueEl.className =
    "w-8 text-right sat-type-compact tabular-nums text-[var(--sat-text-muted)]";

  const renderValue = (v: number): void => {
    valueEl.textContent = options.format ? options.format(v) : String(v);
  };
  renderValue(options.value);

  disposables.addEventListener(slider, "input", () => {
    const next = Number(slider.value);
    if (Number.isFinite(next)) {
      renderValue(next);
      options.onChange(next);
    }
  });

  row.append(label, slider, valueEl);

  return {
    element: row,
    setValue(value) {
      const next = String(value);
      if (slider.value !== next) slider.value = next;
      renderValue(value);
    },
    destroy() {
      row.remove();
    },
  };
}

export function createColorGroupRow(
  initialGroup: GraphColorGroup,
  initialIndex: number,
  callbacks: {
    onChange: (group: GraphColorGroup) => void;
    onRemove: () => void;
    onReorder: (from: number, to: number) => void;
  },
): ColorGroupRowHandle {
  const rowDisposables = new DisposableStore();
  let group = initialGroup;
  let index = initialIndex;

  const row = document.createElement("div");
  row.className = "flex items-center gap-1.5 py-1.5";
  row.dataset.colorGroupId = group.id;

  const dragHandle = document.createElement("span");
  dragHandle.draggable = true;
  dragHandle.className =
    "cursor-grab text-[var(--sat-text-muted)] active:cursor-grabbing";
  const gripIcon = createIconSvg("grip-vertical", { size: 12 });
  if (gripIcon) dragHandle.appendChild(gripIcon);

  rowDisposables.addEventListener(dragHandle, "dragstart", (event) => {
    const dragEvent = event as DragEvent;
    dragEvent.dataTransfer?.setData("text/plain", String(index));
    if (dragEvent.dataTransfer) dragEvent.dataTransfer.effectAllowed = "move";
  });
  rowDisposables.addEventListener(row, "dragover", (event) => {
    event.preventDefault();
  });
  rowDisposables.addEventListener(row, "drop", (event) => {
    event.preventDefault();
    const dragEvent = event as DragEvent;
    const from = Number(dragEvent.dataTransfer?.getData("text/plain"));
    if (Number.isInteger(from)) callbacks.onReorder(from, index);
  });

  const colorInput = document.createElement("input");
  colorInput.type = "color";
  colorInput.className =
    "size-5 shrink-0 cursor-pointer rounded border border-[var(--sat-layout-border)] bg-transparent p-0";
  colorInput.value = group.color.startsWith("#")
    ? group.color.slice(0, 7)
    : "#888888";
  colorInput.setAttribute("aria-label", `Color for group ${index + 1}`);
  rowDisposables.addEventListener(colorInput, "input", () => {
    callbacks.onChange({ ...group, color: colorInput.value });
  });

  const filterInput: VanillaControl<VanillaInputOptions> = mountVanillaInput({
    ariaLabel: `Filter for color group ${index + 1}`,
    value: group.query,
    className: COMPACT_INPUT_CLASS,
    attributes: {
      placeholder: "tag:work  -path:archive",
    },
    onValueChange: (value) => {
      callbacks.onChange({ ...group, query: value });
    },
  });

  const confirmText = (query: string) =>
    query
      ? `Deletes the color group for "${query}"`
      : "Deletes this empty color group";

  const removeBtn = mountVanillaButton({
    type: "button",
    ariaLabel: `Remove color group ${index + 1}`,
    className: ICON_BTN_CLASS,
    attributes: {
      "data-agent-confirm": confirmText(group.query),
    },
    onClick: () => callbacks.onRemove(),
  });
  const trashIcon = createIconSvg("trash", { size: 12 });
  if (trashIcon) removeBtn.element.appendChild(trashIcon);

  row.append(dragHandle, colorInput, filterInput.element, removeBtn.element);

  return {
    element: row,
    update(nextGroup, nextIndex) {
      group = nextGroup;
      index = nextIndex;
      const hex = nextGroup.color.startsWith("#")
        ? nextGroup.color.slice(0, 7)
        : "#888888";
      if (colorInput.value !== hex) colorInput.value = hex;
      colorInput.setAttribute("aria-label", `Color for group ${nextIndex + 1}`);
      filterInput.update({
        ariaLabel: `Filter for color group ${nextIndex + 1}`,
        value: nextGroup.query,
      });
      removeBtn.update({
        ariaLabel: `Remove color group ${nextIndex + 1}`,
        attributes: {
          "data-agent-confirm": confirmText(nextGroup.query),
        },
      });
    },
    destroy() {
      rowDisposables.dispose();
      filterInput.destroy();
      removeBtn.destroy();
      row.remove();
    },
  };
}
