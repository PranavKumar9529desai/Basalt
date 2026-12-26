/**
 * Native "create view" form for the Bases view config popover (ADR-0151).
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaInput,
  mountVanillaSegmentedControl,
} from "@workspace/ui/components/ui/vanilla-primitive";
import type { DisposableStore } from "@workspace/utils/pure";
import { BASE_LAYOUT_DEFINITIONS } from "../../lib/table";
import type { BaseLayoutId } from "../../types";

export interface ViewConfigCreateContext {
  getName(): string;
  setName(next: string): void;
  getLayout(): BaseLayoutId;
  setLayout(next: BaseLayoutId): void;
  commit(): void;
  backToList(): void;
  close(): void;
}

function appendIcon(
  el: HTMLElement,
  name: Parameters<typeof createIconSvg>[0],
  size: number,
): void {
  const icon = createIconSvg(name, { size });
  if (icon) el.appendChild(icon);
}

export function renderViewConfigCreate(
  store: DisposableStore,
  ctx: ViewConfigCreateContext,
): HTMLElement {
  const root = document.createElement("div");
  root.className = "flex flex-col gap-2 p-2.5";
  const header = document.createElement("div");
  header.className = "flex items-center justify-between gap-1";
  const back = mountVanillaButton({
    type: "button",
    className:
      "inline-flex h-6 cursor-pointer items-center gap-1 rounded-[var(--sat-radius-sm)] px-2 sat-type-compact text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
    onClick: ctx.backToList,
  });
  appendIcon(back.element, "chevron-left", 14);
  const backLabel = document.createElement("span");
  backLabel.textContent = "Add view";
  back.element.appendChild(backLabel);
  store.add(() => back.destroy());
  header.appendChild(back.element);
  const close = mountVanillaButton({
    type: "button",
    ariaLabel: "Close",
    className:
      "inline-flex size-6 cursor-pointer items-center justify-center rounded-[var(--sat-radius-sm)] text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
    onClick: ctx.close,
  });
  appendIcon(close.element, "close", 12);
  store.add(() => close.destroy());
  header.appendChild(close.element);
  root.appendChild(header);

  const nameInput = mountVanillaInput({
    ariaLabel: "New view name",
    value: ctx.getName(),
    className:
      "h-7 rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-2 sat-type-compact text-[var(--sat-text-primary)] outline-none",
    attributes: { placeholder: "View name" },
    onValueChange: (next) => {
      ctx.setName(next);
      nameInput.update({ value: next });
    },
  });
  store.add(() => nameInput.destroy());
  nameInput.element.addEventListener("keydown", (event) => {
    if ((event as KeyboardEvent).key === "Enter") ctx.commit();
  });
  root.appendChild(nameInput.element);

  const segmented = mountVanillaSegmentedControl({
    ariaLabel: "New view layout",
    name: "new-view-layout",
    value: ctx.getLayout(),
    items: BASE_LAYOUT_DEFINITIONS.map((def) => ({
      value: def.id,
      text: def.label,
      icon: def.icon,
      iconOnly: true,
    })),
    onValueChange: (next) => ctx.setLayout(next as BaseLayoutId),
  });
  store.add(() => segmented.destroy());
  root.appendChild(segmented.element);

  const create = mountVanillaButton({
    type: "button",
    className:
      "inline-flex h-6 cursor-pointer items-center justify-center rounded-[var(--sat-radius-sm)] bg-[var(--sat-accent-primary)] px-2 sat-type-compact font-medium text-[var(--sat-text-inverse)]",
    onClick: ctx.commit,
  });
  create.element.textContent = "Create view";
  store.add(() => create.destroy());
  root.appendChild(create.element);
  return root;
}
