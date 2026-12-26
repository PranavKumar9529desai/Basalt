/**
 * Native field renderers for the Bases view configuration form (ADR-0151):
 * select/segmented, property picker, and numeric option fields.
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaInput,
  mountVanillaPopover,
  mountVanillaSegmentedControl,
} from "@workspace/ui/components/ui/vanilla-primitive";
import type { DisposableStore } from "@workspace/utils/pure";
import { catalogPickerOptions, formatPropertyLabel } from "../../lib/table";
import type {
  BaseLayoutOptionField,
  BaseResult,
  ExtendedBaseConfigPatch,
} from "../../types";
import { mountNativePicker, type NativePickerHandle } from "./picker";

export interface ViewConfigFieldContext {
  readonly container?: HTMLElement;
  readonly result: BaseResult | null;
  readonly viewData: Record<string, unknown>;
  readonly activeViewId: string;
  readonly run: (change: ExtendedBaseConfigPatch) => void;
}

function createRow(label: string): HTMLDivElement {
  const row = document.createElement("div");
  row.className = "flex items-center justify-between gap-3 py-0.5";
  const text = document.createElement("span");
  text.className =
    "shrink-0 whitespace-nowrap sat-type-compact text-[var(--sat-text-secondary)]";
  text.textContent = label;
  row.appendChild(text);
  return row;
}

function appendIcon(
  el: HTMLElement,
  name: Parameters<typeof createIconSvg>[0],
  size = 12,
): void {
  const icon = createIconSvg(name, { size, className: "shrink-0" });
  if (icon) el.appendChild(icon);
}

function renderPropertyField(
  store: DisposableStore,
  field: BaseLayoutOptionField,
  ctx: ViewConfigFieldContext,
): HTMLDivElement {
  const row = createRow(field.label);
  const currentProp =
    typeof ctx.viewData[field.key] === "string"
      ? String(ctx.viewData[field.key])
      : "";
  const triggerBtn = mountVanillaButton({
    type: "button",
    className:
      "flex h-7 w-36 cursor-pointer items-center justify-between gap-1 rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-2 sat-type-compact text-[var(--sat-text-primary)]",
    onClick: () => undefined,
  });
  const triggerLabel = document.createElement("span");
  triggerLabel.className = "truncate";
  triggerLabel.textContent = currentProp
    ? formatPropertyLabel(currentProp, ctx.result)
    : (field.placeholder ?? "None");
  triggerBtn.element.appendChild(triggerLabel);
  appendIcon(triggerBtn.element, "chevron-down");
  row.appendChild(triggerBtn.element);

  let propPicker: NativePickerHandle | null = null;
  const popover = mountVanillaPopover({
    triggerEl: triggerBtn.element,
    align: "end",
    container: ctx.container,
    className:
      "z-50 w-60 rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-0 shadow-[var(--sat-shadow-lg)] outline-hidden",
    onContentChange: (content) => {
      propPicker?.destroy();
      propPicker = null;
      if (!content) return;
      propPicker = mountNativePicker({
        options: [
          { id: "", label: "None" },
          ...catalogPickerOptions(ctx.result),
        ],
        selectedId: currentProp,
        searchPlaceholder: "Find property…",
        searchLabel: `Find ${field.label}`,
        listLabel: field.label,
        onSelect: (opt) => {
          popover.setOpen(false);
          ctx.run({
            view: ctx.activeViewId,
            view_data: { [field.key]: opt.id || null },
          });
        },
        onEscape: () => popover.setOpen(false),
      });
      content.appendChild(propPicker.element);
    },
  });
  store.add(() => {
    propPicker?.destroy();
    propPicker = null;
    popover.destroy();
    triggerBtn.destroy();
  });
  return row;
}

function renderSelectField(
  store: DisposableStore,
  field: BaseLayoutOptionField,
  ctx: ViewConfigFieldContext,
): HTMLDivElement {
  const row = createRow(field.label);
  const currentVal = String(
    ctx.viewData[field.key] ?? field.options?.[0]?.value ?? "",
  );
  const segmented = mountVanillaSegmentedControl({
    ariaLabel: field.label,
    name: `view-field-${field.key}`,
    value: currentVal,
    items: (field.options ?? []).map((opt) => ({
      value: opt.value,
      text: opt.label,
      icon: opt.icon,
      iconOnly: Boolean(opt.icon),
    })),
    onValueChange: (next) =>
      ctx.run({
        view: ctx.activeViewId,
        view_data: { [field.key]: next },
      }),
  });
  store.add(() => segmented.destroy());
  row.appendChild(segmented.element);
  return row;
}

function renderNumberField(
  store: DisposableStore,
  field: BaseLayoutOptionField,
  ctx: ViewConfigFieldContext,
): HTMLDivElement {
  const row = createRow(field.label);
  const rawVal =
    field.key === "limit"
      ? ctx.result?.view_state.limit || ""
      : (ctx.viewData[field.key] ?? "");
  const input = mountVanillaInput({
    ariaLabel: field.label,
    type: "number",
    value: String(rawVal),
    className:
      "h-7 w-36 rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-2 sat-type-compact text-[var(--sat-text-primary)] outline-none",
    attributes: {
      id: `view-opt-${field.key}`,
      ...(field.min !== undefined ? { min: field.min } : {}),
      ...(field.max !== undefined ? { max: field.max } : {}),
      ...(field.step !== undefined ? { step: field.step } : {}),
      ...(field.placeholder ? { placeholder: field.placeholder } : {}),
    },
    onValueChange: (next) => input.update({ value: next }),
  });
  store.add(() => input.destroy());
  const inputEl = input.element as HTMLInputElement;
  const commit = () => {
    const parsed = Number.parseFloat(inputEl.value);
    const nextVal = Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    ctx.run(
      field.key === "limit"
        ? { view: ctx.activeViewId, limit: nextVal }
        : {
            view: ctx.activeViewId,
            view_data: { [field.key]: nextVal },
          },
    );
  };
  store.addEventListener(inputEl, "blur", commit);
  store.addEventListener(inputEl, "keydown", (event) => {
    if ((event as KeyboardEvent).key === "Enter") commit();
  });
  row.appendChild(inputEl);
  return row;
}

export function renderViewConfigField(
  store: DisposableStore,
  field: BaseLayoutOptionField,
  ctx: ViewConfigFieldContext,
): HTMLElement {
  if (field.kind === "select" && field.options) {
    return renderSelectField(store, field, ctx);
  }
  if (field.kind === "property") {
    return renderPropertyField(store, field, ctx);
  }
  return renderNumberField(store, field, ctx);
}
