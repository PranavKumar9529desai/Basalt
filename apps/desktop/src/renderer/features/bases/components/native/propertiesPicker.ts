/**
 * Native Vanilla TS Bases Properties picker (schema surface, ADR-0151):
 * in-view order/reorder, catalog toggle/create, display names, summaries,
 * and formula configuration over vanilla-primitive controls.
 */
import { createIconSvg } from "@workspace/icons";
import type { IconName } from "@workspace/ui/components/icons";
import {
  mountVanillaButton,
  mountVanillaInput,
  mountVanillaPopover,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore, type ReadonlySignal } from "@workspace/utils/pure";
import {
  catalogPickerOptions,
  formatPropertyLabel,
  propertyDescriptor,
} from "../../lib/table";
import type { BaseResult, ExtendedBaseConfigPatch } from "../../types";
import { bindInputChangeFallback } from "./inputBridge";
import { mountNativePicker, type NativePickerHandle } from "./picker";
import { SUMMARY_AGGREGATES } from "./propertiesConstants";

export interface NativePropertiesPickerOptions {
  readonly result: ReadonlySignal<BaseResult | null>;
  readonly patch: (change: ExtendedBaseConfigPatch) => Promise<void>;
  readonly onNotice: (message: string) => void;
  readonly container?: HTMLElement;
}

export interface NativePropertiesPickerHandle {
  readonly element: HTMLElement;
  readonly disposables: DisposableStore;
  setOpen(open: boolean): void;
  destroy(): void;
}

type Mode = "list" | "config" | "formula";

export function mountPropertiesPicker(
  options: NativePropertiesPickerOptions,
): NativePropertiesPickerHandle {
  const disposables = new DisposableStore();
  let open = false;
  let disposed = false;
  let mode: Mode = "list";
  let configPropId = "";
  let displayNameDraft = "";
  let displayNameSeed = "";
  let formulaExprDraft = "";
  let newFormulaName = "";
  let newFormulaExpr = "";
  let contentStore: DisposableStore | null = null;
  let contentRoot: HTMLDivElement | null = null;
  let picker: NativePickerHandle | null = null;

  const result = () => options.result.get();
  const order = () =>
    result()?.columns.map((column) => column.id) ?? ["file.name"];
  const run = (change: ExtendedBaseConfigPatch) => {
    void options.patch(change).catch((err: unknown) =>
      options.onNotice(String(err)),
    );
  };

  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className =
    "inline-flex h-6 cursor-pointer items-center gap-1 rounded-[var(--sat-radius-sm)] px-2 sat-type-compact text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]";
  const triggerIcon = createIconSvg("sliders-horizontal", { size: 13 });
  if (triggerIcon) trigger.appendChild(triggerIcon);
  const triggerLabel = document.createElement("span");
  triggerLabel.textContent = "Properties";
  trigger.appendChild(triggerLabel);

  const openPropertyConfig = (propId: string) => {
    configPropId = propId;
    const seeded = propertyDescriptor(result(), propId)?.label ?? "";
    displayNameSeed = seeded;
    displayNameDraft = seeded;
    const formulaKey = propId.startsWith("formula.")
      ? propId.slice("formula.".length)
      : "";
    formulaExprDraft = formulaKey ? (result()?.formulas?.[formulaKey] ?? "") : "";
    mode = "config";
    renderContent();
  };

  const toggleProperty = (id: string, nextSelected: boolean) => {
    const currentOrder = order();
    const nextOrder = nextSelected
      ? currentOrder.includes(id)
        ? currentOrder
        : [...currentOrder, id]
      : currentOrder.filter((entry) => entry !== id);
    run({ order: nextOrder });
  };

  const createProperty = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (!order().includes(trimmed)) run({ order: [...order(), trimmed] });
  };

  const commitFormula = () => {
    const name = newFormulaName.trim();
    const expr = newFormulaExpr.trim();
    if (!name || !expr) return;
    const formulaId = `formula.${name}`;
    const nextOrder = order().includes(formulaId)
      ? order()
      : [...order(), formulaId];
    run({ formulas: { [name]: expr }, order: nextOrder });
    newFormulaName = "";
    newFormulaExpr = "";
    mode = "list";
    renderContent();
  };

  const toActiveOption = (id: string) => ({
    id,
    label: formatPropertyLabel(id, result()),
    icon: (propertyDescriptor(result(), id)?.icon ?? undefined) as
      | IconName
      | undefined,
    hasSubView: true,
  });

  const renderList = (store: DisposableStore) => {
    const currentOrder = order();
    const activeItems = currentOrder.map(toActiveOption);
    const inactiveOptions = catalogPickerOptions(result())
      .filter((option) => !currentOrder.includes(option.id))
      .map((option) => ({ ...option, hasSubView: true }));
    picker = mountNativePicker({
      options: inactiveOptions,
      mode: "multi",
      closeOnSelect: false,
      selectedIds: currentOrder,
      activeItems,
      activeLabel: "In view",
      inactiveLabel: "All properties",
      searchPlaceholder: "Find or create…",
      searchLabel: "Find or create property",
      listLabel: "Properties",
      onToggle: (opt, nextSelected) => toggleProperty(opt.id, nextSelected),
      onCreate: createProperty,
      createLabel: (q) => `Add property "${q}"`,
      onReorderActive: (ids) => run({ order: [...ids] }),
      onDrillDown: (opt) => openPropertyConfig(opt.id),
      footerActions: [
        {
          id: "add-formula",
          label: "Add formula",
          icon: "calculator",
          onSelect: () => {
            mode = "formula";
            renderContent();
          },
        },
        {
          id: "hide-all",
          label: "Hide all",
          icon: "close",
          onSelect: () => run({ order: [] }),
        },
      ],
      onEscape: () => setOpen(false),
    });
    store.add(() => {
      picker?.destroy();
      picker = null;
    });
    return picker.element;
  };

  const renderFormula = (store: DisposableStore) => {
    const root = document.createElement("div");
    root.className = "flex w-64 flex-col gap-2 p-2.5";
    const header = document.createElement("div");
    header.className = "flex items-center justify-between";
    const back = mountVanillaButton({
      type: "button",
      className:
        "inline-flex h-6 cursor-pointer items-center gap-1 rounded-[var(--sat-radius-sm)] px-2 sat-type-compact text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
      onClick: () => {
        mode = "list";
        renderContent();
      },
    });
    const backIcon = createIconSvg("chevron-left", { size: 14 });
    if (backIcon) back.element.appendChild(backIcon);
    const backText = document.createElement("span");
    backText.textContent = "Add formula";
    back.element.appendChild(backText);
    store.add(() => back.destroy());
    header.appendChild(back.element);
    root.appendChild(header);

    let save: ReturnType<typeof mountVanillaButton> | null = null;
    const syncSave = () => {
      save?.update({
        disabled:
          !newFormulaName.trim() || !newFormulaExpr.trim(),
      });
    };
    const nameInput = mountVanillaInput({
      ariaLabel: "Formula name",
      value: newFormulaName,
      className:
        "h-7 rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-2 sat-type-compact text-[var(--sat-text-primary)] outline-none",
      attributes: { placeholder: "Formula name" },
      onValueChange: (next) => {
        newFormulaName = next;
        nameInput.update({ value: next });
        syncSave();
      },
    });
    store.add(() => nameInput.destroy());
    bindInputChangeFallback(
      nameInput.element as HTMLInputElement,
      () => newFormulaName,
      (next) => {
        newFormulaName = next;
        nameInput.update({ value: next });
        syncSave();
      },
      store,
    );
    const exprInput = mountVanillaInput({
      ariaLabel: "Formula expression",
      value: newFormulaExpr,
      className:
        "h-7 rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-2 sat-type-compact text-[var(--sat-text-primary)] outline-none",
      attributes: { placeholder: "e.g. rating * 2" },
      onValueChange: (next) => {
        newFormulaExpr = next;
        exprInput.update({ value: next });
        syncSave();
      },
    });
    store.add(() => exprInput.destroy());
    bindInputChangeFallback(
      exprInput.element as HTMLInputElement,
      () => newFormulaExpr,
      (next) => {
        newFormulaExpr = next;
        exprInput.update({ value: next });
        syncSave();
      },
      store,
    );
    exprInput.element.addEventListener("keydown", (event) => {
      if ((event as KeyboardEvent).key === "Enter") commitFormula();
    });
    root.append(nameInput.element, exprInput.element);

    save = mountVanillaButton({
      type: "button",
      disabled: !newFormulaName.trim() || !newFormulaExpr.trim(),
      className:
        "inline-flex h-6 cursor-pointer items-center justify-center rounded-[var(--sat-radius-sm)] bg-[var(--sat-accent-primary)] px-2 sat-type-compact font-medium text-[var(--sat-text-inverse)] disabled:opacity-50",
      onClick: commitFormula,
    });
    save.element.textContent = "Save formula";
    store.add(() => save?.destroy());
    root.appendChild(save.element);
    return root;
  };

  const renderConfig = (store: DisposableStore) => {
    const root = document.createElement("div");
    root.className = "flex w-64 flex-col";
    const header = document.createElement("div");
    header.className =
      "flex items-center justify-between border-b border-[var(--sat-layout-border)] px-2.5 py-2";
    const back = mountVanillaButton({
      type: "button",
      className:
        "inline-flex h-6 max-w-44 cursor-pointer items-center gap-1 truncate rounded-[var(--sat-radius-sm)] px-2 sat-type-compact text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
      onClick: () => {
        mode = "list";
        renderContent();
      },
    });
    const backIcon = createIconSvg("chevron-left", { size: 14 });
    if (backIcon) back.element.appendChild(backIcon);
    const title = document.createElement("span");
    title.className = "max-w-44 truncate";
    title.textContent = formatPropertyLabel(configPropId, result());
    back.element.appendChild(title);
    store.add(() => back.destroy());
    header.appendChild(back.element);
    root.appendChild(header);

    const body = document.createElement("div");
    body.className = "flex flex-col gap-3 p-2.5";

    const nameGroup = document.createElement("div");
    nameGroup.className = "flex flex-col gap-1";
    const nameLabel = document.createElement("label");
    nameLabel.htmlFor = "prop-display-name";
    nameLabel.className =
      "sat-type-label font-normal text-[var(--sat-text-secondary)]";
    nameLabel.textContent = "Display name";
    const nameInput = mountVanillaInput({
      ariaLabel: "Display name",
      value: displayNameDraft,
      className:
        "h-7 rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-2 sat-type-compact text-[var(--sat-text-primary)] outline-none",
      attributes: {
        id: "prop-display-name",
        placeholder: formatPropertyLabel(configPropId, result()),
      },
      onValueChange: (next) => {
        displayNameDraft = next;
        nameInput.update({ value: next });
      },
    });
    store.add(() => nameInput.destroy());
    bindInputChangeFallback(
      nameInput.element as HTMLInputElement,
      () => displayNameDraft,
      (next) => {
        displayNameDraft = next;
        nameInput.update({ value: next });
      },
      store,
    );
    nameInput.element.addEventListener("blur", () => {
      const next = displayNameDraft.trim();
      if (next === displayNameSeed.trim()) return;
      displayNameSeed = next;
      run({
        properties: {
          [configPropId]: { displayName: next || null },
        },
      });
    });
    nameGroup.append(nameLabel, nameInput.element);
    body.appendChild(nameGroup);

    const summaryGroup = document.createElement("div");
    summaryGroup.className = "flex flex-col gap-1";
    const summaryLabel = document.createElement("span");
    summaryLabel.className = "sat-type-label text-[var(--sat-text-secondary)]";
    summaryLabel.textContent = "Summary";
    const summaryGrid = document.createElement("div");
    summaryGrid.className = "flex flex-wrap gap-1";
    for (const agg of SUMMARY_AGGREGATES) {
      const button = mountVanillaButton({
        type: "button",
        className:
          "inline-flex h-6 cursor-pointer items-center rounded-[var(--sat-radius-sm)] px-2 sat-type-compact text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]",
        onClick: () => run({ summaries: { [configPropId]: agg || null } }),
      });
      button.element.textContent = agg || "None";
      store.add(() => button.destroy());
      summaryGrid.appendChild(button.element);
    }
    summaryGroup.append(summaryLabel, summaryGrid);
    body.appendChild(summaryGroup);
    root.appendChild(body);

    if (configPropId.startsWith("formula.")) {
      const formulaSection = document.createElement("div");
      formulaSection.className =
        "flex flex-col gap-1 border-t border-[var(--sat-layout-border)] px-2.5 py-2";
      const exprInput = mountVanillaInput({
        ariaLabel: "Formula expression",
        value: formulaExprDraft,
        className:
          "h-7 rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-2 sat-type-compact text-[var(--sat-text-primary)] outline-none",
        attributes: { id: "prop-formula-expr" },
        onValueChange: (next) => {
          formulaExprDraft = next;
          exprInput.update({ value: next });
        },
      });
      store.add(() => exprInput.destroy());
      bindInputChangeFallback(
        exprInput.element as HTMLInputElement,
        () => formulaExprDraft,
        (next) => {
          formulaExprDraft = next;
          exprInput.update({ value: next });
        },
        store,
      );
      const actions = document.createElement("div");
      actions.className = "flex items-center justify-between gap-1";
      const save = mountVanillaButton({
        type: "button",
        className:
          "inline-flex h-6 cursor-pointer items-center rounded-[var(--sat-radius-sm)] bg-[var(--sat-accent-primary)] px-2 sat-type-compact font-medium text-[var(--sat-text-inverse)]",
        onClick: () => {
          const name = configPropId.slice("formula.".length);
          if (!formulaExprDraft.trim()) return;
          run({ formulas: { [name]: formulaExprDraft.trim() } });
        },
      });
      save.element.textContent = "Save";
      store.add(() => save.destroy());
      const remove = mountVanillaButton({
        type: "button",
        className:
          "inline-flex h-6 cursor-pointer items-center rounded-[var(--sat-radius-sm)] px-2 sat-type-compact text-[var(--sat-state-danger)] hover:bg-[var(--sat-surface-3)]",
        onClick: () => {
          const name = configPropId.slice("formula.".length);
          run({
            formulas: { [name]: null },
            order: order().filter((id) => id !== configPropId),
          });
          mode = "list";
          renderContent();
        },
      });
      remove.element.textContent = "Delete formula";
      store.add(() => remove.destroy());
      actions.append(save.element, remove.element);
      formulaSection.append(exprInput.element, actions);
      root.appendChild(formulaSection);
    }
    return root;
  };

  const renderContent = () => {
    if (!contentRoot || disposed) return;
    contentStore?.dispose();
    const store = new DisposableStore();
    contentStore = store;
    contentRoot.replaceChildren();
    picker = null;
    if (mode === "list") {
      contentRoot.appendChild(renderList(store));
    } else if (mode === "formula") {
      contentRoot.appendChild(renderFormula(store));
    } else {
      contentRoot.appendChild(renderConfig(store));
    }
  };

  const popover = mountVanillaPopover({
    triggerEl: trigger,
    open,
    align: "end",
    container: options.container,
    contentAttributes: { "data-bases-properties-picker": "" },
    className:
      "z-50 min-w-[280px] max-w-[calc(100vw-24px)] rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-0 shadow-[var(--sat-shadow-lg)] outline-hidden",
    onOpenChange: (nextOpen) => {
      if (nextOpen === open) return;
      setOpen(nextOpen);
    },
    onContentChange: (content) => {
      contentRoot = content;
      if (!content) {
        contentStore?.dispose();
        contentStore = null;
        picker = null;
        return;
      }
      mode = "list";
      renderContent();
    },
  });

  const setOpen = (nextOpen: boolean) => {
    open = nextOpen;
    popover.setOpen(nextOpen);
    if (!nextOpen) {
      mode = "list";
      configPropId = "";
    }
  };

  disposables.add(() => {
    contentStore?.dispose();
    contentStore = null;
    picker?.destroy();
    picker = null;
    popover.destroy();
    trigger.remove();
  });

  return {
    element: trigger,
    disposables,
    setOpen,
    destroy() {
      if (disposed) return;
      disposed = true;
      disposables.dispose();
    },
  };
}
