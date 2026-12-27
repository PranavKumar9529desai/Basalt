import type { AssetInfo } from "@workspace/platform";
import {
  mountVanillaCheckbox,
  type VanillaCheckbox,
} from "@workspace/ui/components/ui/vanilla-primitive";

export interface OrphanAttachmentsSectionHandle {
  readonly element: HTMLDivElement;
  update(assets: readonly AssetInfo[], checked: boolean): void;
  destroy(): void;
}

function orphanLabel(count: number): string {
  return count === 1
    ? "Also delete 1 unreferenced attachment?"
    : `Also delete ${count} unreferenced attachments?`;
}

/**
 * Checkbox + compact path list shown inside the delete confirmation dialog
 * when deleting notes/folders leaves referenced attachments orphaned.
 */
export function createOrphanAttachmentsSection(
  onCheckedChange: (checked: boolean) => void,
): OrphanAttachmentsSectionHandle {
  const element = document.createElement("div");
  element.setAttribute("data-slot", "delete-orphan-attachments");
  element.className =
    "flex flex-col gap-2 rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] p-2.5";

  const row = document.createElement("label");
  row.className = "flex cursor-pointer items-center gap-2 select-none";

  const checkbox: VanillaCheckbox = mountVanillaCheckbox({
    checked: false,
    ariaLabel: "Also delete unreferenced attachments",
    onCheckedChange: (next) => {
      onCheckedChange(next === true);
    },
  });

  const labelText = document.createElement("span");
  labelText.className = "sat-type-compact text-[var(--sat-text-primary)]";
  row.append(checkbox.element, labelText);

  const list = document.createElement("ul");
  list.className =
    "max-h-28 overflow-y-auto pl-6 space-y-0.5 sat-type-micro text-[var(--sat-text-muted)]";

  element.append(row, list);

  return {
    element,
    update(assets, checked) {
      const text = orphanLabel(assets.length);
      labelText.textContent = text;
      checkbox.update({
        checked,
        ariaLabel: text,
      });
      list.replaceChildren();
      for (const asset of assets) {
        const item = document.createElement("li");
        item.className = "truncate";
        item.textContent = asset.path;
        list.appendChild(item);
      }
    },
    destroy() {
      checkbox.destroy();
    },
  };
}
