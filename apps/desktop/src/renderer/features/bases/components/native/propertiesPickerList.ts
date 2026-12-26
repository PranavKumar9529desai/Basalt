/**
 * Option builder for the native Bases Properties picker list: a flat list
 * (active properties in view order, then remaining properties alphabetically)
 * mirroring Obsidian's properties menu.
 */
import type { IconName } from "@workspace/ui/components/icons";
import {
  catalogPickerOptions,
  formatPropertyLabel,
  propertyDescriptor,
} from "../../lib/table";
import type { BaseResult } from "../../types";
import type { NativePickerOptions } from "./picker";

export interface PropertiesPickerListArgs {
  readonly result: BaseResult | null;
  readonly order: readonly string[];
  readonly toggleProperty: (id: string, nextSelected: boolean) => void;
  readonly createProperty: (name: string) => void;
  readonly reorderProperties: (ids: readonly string[]) => void;
  readonly openPropertyConfig: (id: string) => void;
  readonly showFormula: () => void;
  readonly hideAll: () => void;
  readonly close: () => void;
}

export function buildPropertiesPickerOptions(
  args: PropertiesPickerListArgs,
): NativePickerOptions {
  const currentOrder = args.order;
  const toActiveOption = (id: string) => ({
    id,
    label: formatPropertyLabel(id, args.result),
    icon: (propertyDescriptor(args.result, id)?.icon ?? undefined) as
      | IconName
      | undefined,
    hasSubView: true,
  });
  const activeItems = currentOrder.map(toActiveOption);
  const inactiveOptions = catalogPickerOptions(args.result)
    .filter(
      (option) =>
        option.id !== "file.file" && !currentOrder.includes(option.id),
    )
    .sort((left, right) =>
      left.label.localeCompare(right.label, undefined, { sensitivity: "base" }),
    )
    .map((option) => ({ ...option, hasSubView: true }));
  return {
    options: inactiveOptions,
    mode: "multi",
    closeOnSelect: false,
    selectedIds: currentOrder,
    activeItems,
    searchPlaceholder: "Find or create…",
    searchLabel: "Find or create property",
    listLabel: "Properties",
    onToggle: (opt, nextSelected) => args.toggleProperty(opt.id, nextSelected),
    onCreate: args.createProperty,
    createLabel: (q) => `Add property "${q}"`,
    onReorderActive: (ids) => args.reorderProperties([...ids]),
    onDrillDown: (opt) => args.openPropertyConfig(opt.id),
    footerActions: [
      {
        id: "add-formula",
        label: "Add formula",
        icon: "calculator",
        onSelect: args.showFormula,
      },
      {
        id: "hide-all",
        label: "Hide all",
        icon: "close",
        onSelect: args.hideAll,
      },
    ],
    onEscape: args.close,
  };
}
