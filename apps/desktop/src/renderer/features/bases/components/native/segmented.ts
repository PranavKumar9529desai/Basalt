import { createIconSvg } from "@workspace/icons";
import type { IconName } from "@workspace/ui/components/icons";
import {
  mountVanillaSegmentedControl,
  type VanillaSegmentedControl,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";

export interface NativeSegmentedItem {
  readonly value: string;
  readonly label: string;
  readonly icon?: IconName;
}

export interface NativeSegmentedOptions {
  readonly ariaLabel: string;
  readonly name?: string;
  readonly value: string | null;
  readonly items: readonly NativeSegmentedItem[];
  readonly onValueChange: (value: string) => void;
  readonly className?: string;
  readonly itemClassName?: string;
}

export interface NativeSegmentedHandle {
  readonly element: HTMLDivElement;
  readonly control: VanillaSegmentedControl;
  update(value: string | null, items?: readonly NativeSegmentedItem[]): void;
  destroy(): void;
}

function paintItemContent(
  button: HTMLButtonElement,
  item: NativeSegmentedItem,
): void {
  button.setAttribute("aria-label", item.label);
  button.replaceChildren();
  if (item.icon) {
    const icon = createIconSvg(item.icon, { size: 14 });
    if (icon) button.appendChild(icon);
    const sr = document.createElement("span");
    sr.className = "sr-only";
    sr.textContent = item.label;
    button.appendChild(sr);
  } else {
    button.textContent = item.label;
  }
}

export function mountNativeSegmented(
  options: NativeSegmentedOptions,
  disposables?: DisposableStore,
): NativeSegmentedHandle {
  let current = options;
  const localStore = new DisposableStore();
  const control = mountVanillaSegmentedControl({
    ariaLabel: options.ariaLabel,
    name: options.name,
    value: options.value,
    items: options.items.map((item) => ({
      value: item.value,
      text: item.label,
    })),
    className: options.className ?? "rounded-[var(--sat-radius-sm)]",
    itemClassName: options.itemClassName,
    onValueChange: (value) => {
      if (value !== null) options.onValueChange(value);
    },
  });
  for (const [value, button] of control.items) {
    const item = options.items.find((entry) => entry.value === value);
    if (item) paintItemContent(button, item);
  }
  localStore.add(() => control.destroy());
  disposables?.add(() => localStore.dispose());

  return {
    element: control.element,
    control,
    update(value, items) {
      if (!items) {
        control.update({ value });
        return;
      }
      current = { ...current, value, items };
      control.update({
        value,
        items: items.map((item) => ({
          value: item.value,
          text: item.label,
        })),
      });
      for (const [itemValue, button] of control.items) {
        const item = items.find((entry) => entry.value === itemValue);
        if (item) paintItemContent(button, item);
      }
    },
    destroy() {
      localStore.dispose();
    },
  };
}
