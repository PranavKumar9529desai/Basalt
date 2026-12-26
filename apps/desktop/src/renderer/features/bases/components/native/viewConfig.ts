/**
 * Native Vanilla TS + Signal Bases View switcher / configure popover
 * (ADR-0151): view list with drill-down, create view, configure name/source/
 * layout/options, and nested pickers over vanilla-primitive controls.
 */
import { createIconSvg } from "@workspace/icons";
import type { IconName } from "@workspace/ui/components/icons";
import {
  mountVanillaButton,
  mountVanillaInput,
  mountVanillaPopover,
  mountVanillaSegmentedControl,
} from "@workspace/ui/components/ui/vanilla-primitive";
import {
  DisposableStore,
  effect,
  type ReadonlySignal,
} from "@workspace/utils/pure";
import { BASE_LAYOUT_DEFINITIONS, getLayoutDefinition } from "../../lib/table";
import type {
  BaseLayoutId,
  BaseResult,
  ExtendedBaseConfigPatch,
} from "../../types";
import { bindInputChangeFallback } from "./inputBridge";
import { mountNativePicker, type NativePickerHandle } from "./picker";
import { renderViewConfigCreate } from "./viewConfigCreate";
import { renderViewConfigField } from "./viewConfigFields";
import { mountViewActionsMenu } from "./viewActions";

export interface NativeViewConfigOptions {
  readonly result: ReadonlySignal<BaseResult | null>;
  readonly activeViewType: string;
  readonly onView: (name: string) => void;
  readonly patch: (change: ExtendedBaseConfigPatch) => Promise<void>;
  readonly onNotice: (message: string) => void;
  readonly container?: HTMLElement;
}

export interface NativeViewConfigHandle {
  readonly element: HTMLElement;
  readonly disposables: DisposableStore;
  setOpen(open: boolean): void;
  setViewType(next: string): void;
  destroy(): void;
}

type Mode = "list" | "configure" | "create";

function createPopoverTrigger(
  ariaLabel: string,
  className: string,
): HTMLButtonElement {
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.setAttribute("aria-label", ariaLabel);
  trigger.className = className;
  return trigger;
}

export function mountViewConfigPopover(
  options: NativeViewConfigOptions,
): NativeViewConfigHandle {
  const disposables = new DisposableStore();
  let open = false;
  let disposed = false;
  let mode: Mode = "list";
  let viewType = options.activeViewType;
  let targetView = "";
  let draftName = "";
  let newViewName = "";
  let newViewLayout: BaseLayoutId = "cards";
  let contentStore: DisposableStore | null = null;
  let contentRoot: HTMLDivElement | null = null;
  let picker: NativePickerHandle | null = null;

  const currentResult = () => options.result.get();
  const currentView = () => {
    const res = currentResult();
    const views = res?.views ?? [res?.view ?? "Default view"];
    return res?.view ?? views[0] ?? "Default view";
  };
  const activeViewId = () => targetView || currentView();
  const run = (change: ExtendedBaseConfigPatch) => {
    void options
      .patch(change)
      .catch((err: unknown) => options.onNotice(String(err)));
  };

  const trigger = createPopoverTrigger(
    "View switcher",
    "inline-flex h-6 max-w-40 cursor-pointer items-center gap-1 rounded-[var(--sat-radius-sm)] px-2 sat-type-compact text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
  );

  const paintTrigger = () => {
    const layout = getLayoutDefinition(
      viewType ?? currentResult()?.view_type ?? "cards",
    );
    trigger.replaceChildren();
    const icon = createIconSvg(layout.icon, { size: 14 });
    if (icon) trigger.appendChild(icon);
    const label = document.createElement("span");
    label.className = "max-w-36 truncate";
    label.textContent = currentView();
    trigger.appendChild(label);
    const chevron = createIconSvg("chevron-down", { size: 12 });
    if (chevron) trigger.appendChild(chevron);
  };
  paintTrigger();

  const openConfigure = (viewName: string) => {
    targetView = viewName;
    draftName = viewName;
    mode = "configure";
    renderContent();
  };
  const commitRename = () => {
    const trimmed = draftName.trim();
    if (!trimmed || trimmed === targetView) return;
    run({ rename_view: { from: targetView, to: trimmed }, view: trimmed });
    if (targetView === currentView()) options.onView(trimmed);
    targetView = trimmed;
  };
  const commitNewView = () => {
    const trimmed = newViewName.trim();
    if (!trimmed) return;
    run({ add_view: { name: trimmed, type: newViewLayout }, view: trimmed });
    options.onView(trimmed);
    newViewName = "";
    newViewLayout = "cards";
    setOpen(false);
  };
  const handleSelectLayout = (nextId: BaseLayoutId) => {
    run({ view: activeViewId(), view_type: nextId });
  };

  const createRow = (label: string): HTMLDivElement => {
    const row = document.createElement("div");
    row.className = "flex items-center justify-between gap-3 py-0.5";
    const text = document.createElement("span");
    text.className =
      "shrink-0 whitespace-nowrap sat-type-compact text-[var(--sat-text-secondary)]";
    text.textContent = label;
    row.appendChild(text);
    return row;
  };

  const appendIcon = (el: HTMLElement, name: IconName, size = 12) => {
    const icon = createIconSvg(name, { size, className: "shrink-0" });
    if (icon) el.appendChild(icon);
  };

  const renderConfigure = (store: DisposableStore) => {
    const root = document.createElement("div");
    root.className = "flex w-[264px] flex-col";
    const result = currentResult();
    const viewData = result?.view_data ?? {};
    const currentLayout = getLayoutDefinition(viewType);
    const views = result?.views ?? [result?.view ?? "Default view"];

    const header = document.createElement("div");
    header.className =
      "flex items-center justify-between gap-1 border-b border-[var(--sat-layout-border)] px-2.5 py-2";
    const back = mountVanillaButton({
      type: "button",
      className:
        "inline-flex h-6 cursor-pointer items-center gap-1 rounded-[var(--sat-radius-sm)] px-2 sat-type-compact text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
      onClick: () => {
        mode = "list";
        renderContent();
      },
    });
    appendIcon(back.element, "chevron-left", 14);
    const backLabel = document.createElement("span");
    backLabel.textContent = "Configure view";
    back.element.appendChild(backLabel);
    store.add(() => back.destroy());
    header.appendChild(back.element);

    const headerActions = document.createElement("div");
    headerActions.className = "flex items-center gap-0.5";
    const actions = mountViewActionsMenu({
      viewName: targetView,
      deleteDisabled: views.length <= 1,
      container: options.container,
      onDuplicate: () => {
        const copyName = `${targetView} copy`;
        run({
          duplicate_view: { from: targetView, to: copyName },
          view: copyName,
        });
        options.onView(copyName);
        setOpen(false);
      },
      onDelete: () => {
        run({ delete_view: targetView });
        setOpen(false);
      },
    });
    store.add(() => actions.destroy());
    headerActions.appendChild(actions.element);
    const close = mountVanillaButton({
      type: "button",
      ariaLabel: "Close",
      className:
        "inline-flex size-6 cursor-pointer items-center justify-center rounded-[var(--sat-radius-sm)] text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
      onClick: () => setOpen(false),
    });
    appendIcon(close.element, "close", 12);
    store.add(() => close.destroy());
    headerActions.appendChild(close.element);
    header.appendChild(headerActions);
    root.appendChild(header);

    const body = document.createElement("div");
    body.className = "flex flex-col gap-2 p-2.5";

    const nameRow = createRow("Name");
    const nameInput = mountVanillaInput({
      ariaLabel: "View name",
      value: draftName,
      className:
        "h-7 w-36 rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-2 sat-type-compact text-[var(--sat-text-primary)] outline-none",
      attributes: { id: "configure-view-name" },
      onValueChange: (next) => {
        draftName = next;
        nameInput.update({ value: next });
      },
    });
    store.add(() => nameInput.destroy());
    bindInputChangeFallback(
      nameInput.element as HTMLInputElement,
      () => draftName,
      (next) => {
        draftName = next;
        nameInput.update({ value: next });
      },
      store,
    );
    nameInput.element.addEventListener("blur", commitRename);
    nameInput.element.addEventListener("keydown", (event) => {
      if ((event as KeyboardEvent).key === "Enter") commitRename();
    });
    nameRow.appendChild(nameInput.element);
    body.appendChild(nameRow);

    const sourceRow = createRow("Source");
    const sourceSegmented = mountVanillaSegmentedControl({
      ariaLabel: "Source",
      name: "base-source",
      value: result?.source ?? "files",
      items: [
        { value: "files", text: "Files" },
        { value: "tasks", text: "Tasks" },
      ],
      onValueChange: (next) => run({ source: next === "files" ? null : next }),
    });
    store.add(() => sourceSegmented.destroy());
    sourceRow.appendChild(sourceSegmented.element);
    body.appendChild(sourceRow);

    const layoutRow = createRow("Layout");
    const layoutTrigger = mountVanillaButton({
      type: "button",
      ariaLabel: "Layout selector",
      className:
        "flex h-7 w-36 cursor-pointer items-center justify-between gap-1 rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-2 sat-type-compact text-[var(--sat-text-primary)]",
      onClick: () => undefined,
    });
    const layoutLabel = document.createElement("span");
    layoutLabel.className = "flex min-w-0 items-center gap-1.5 truncate";
    appendIcon(layoutLabel, currentLayout.icon);
    const layoutText = document.createElement("span");
    layoutText.className = "truncate";
    layoutText.textContent = currentLayout.label;
    layoutLabel.appendChild(layoutText);
    layoutTrigger.element.appendChild(layoutLabel);
    appendIcon(layoutTrigger.element, "chevron-down");
    store.add(() => layoutTrigger.destroy());
    layoutRow.appendChild(layoutTrigger.element);

    let layoutPicker: NativePickerHandle | null = null;
    const layoutPopover = mountVanillaPopover({
      triggerEl: layoutTrigger.element,
      align: "end",
      container: options.container,
      className:
        "z-50 w-56 rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-0 shadow-[var(--sat-shadow-lg)] outline-hidden",
      onContentChange: (content) => {
        layoutPicker?.destroy();
        layoutPicker = null;
        if (!content) return;
        layoutPicker = mountNativePicker({
          options: BASE_LAYOUT_DEFINITIONS.map((def) => ({
            id: def.id,
            label: def.label,
            icon: def.icon,
          })),
          selectedId: currentLayout.id,
          searchPlaceholder: "Layout…",
          searchLabel: "Find layout",
          listLabel: "Layout",
          onSelect: (opt) => {
            layoutPopover.setOpen(false);
            handleSelectLayout(opt.id as BaseLayoutId);
          },
          onEscape: () => layoutPopover.setOpen(false),
        });
        content.appendChild(layoutPicker.element);
      },
    });
    store.add(() => {
      layoutPicker?.destroy();
      layoutPicker = null;
      layoutPopover.destroy();
    });
    body.appendChild(layoutRow);
    root.appendChild(body);

    const optionsWrap = document.createElement("div");
    optionsWrap.className =
      "flex flex-col gap-0.5 border-t border-[var(--sat-layout-border)] px-2.5 py-2";
    for (const field of currentLayout.getViewOptions()) {
      optionsWrap.appendChild(
        renderViewConfigField(store, field, {
          container: options.container,
          result,
          viewData,
          activeViewId: activeViewId(),
          run,
        }),
      );
    }
    root.appendChild(optionsWrap);
    return root;
  };

  const renderCreate = (store: DisposableStore) =>
    renderViewConfigCreate(store, {
      getName: () => newViewName,
      setName: (next) => {
        newViewName = next;
      },
      getLayout: () => newViewLayout,
      setLayout: (next) => {
        newViewLayout = next;
      },
      commit: commitNewView,
      backToList: () => {
        mode = "list";
        renderContent();
      },
      close: () => setOpen(false),
    });

  const renderList = (store: DisposableStore) => {
    const root = document.createElement("div");
    const res = currentResult();
    const views = res?.views ?? [res?.view ?? "Default view"];
    const view = currentView();
    const layout = getLayoutDefinition(viewType);
    picker = mountNativePicker({
      options: views.map((viewName) => ({
        id: viewName,
        label: viewName,
        icon: (viewName === view ? layout.icon : "layout-grid") as IconName,
        hasSubView: true,
      })),
      selectedId: view,
      searchLabel: "Search views",
      searchPlaceholder: "Search…",
      listLabel: "Views",
      onSelect: (opt) => {
        options.onView(opt.id);
        setOpen(false);
      },
      onDrillDown: (opt) => openConfigure(opt.id),
      footerActions: [
        {
          id: "add-view",
          label: "Add view",
          icon: "plus",
          onSelect: () => {
            mode = "create";
            renderContent();
          },
        },
      ],
      onEscape: () => setOpen(false),
    });
    store.add(() => {
      picker?.destroy();
      picker = null;
    });
    root.appendChild(picker.element);
    return root;
  };

  const renderContent = () => {
    if (!contentRoot || disposed) return;
    contentStore?.dispose();
    const store = new DisposableStore();
    contentStore = store;
    contentRoot.replaceChildren();
    picker = null;
    const modeEl = document.createElement("div");
    contentRoot.appendChild(modeEl);
    if (mode === "list") {
      modeEl.appendChild(renderList(store));
    } else if (mode === "create") {
      modeEl.appendChild(renderCreate(store));
    } else {
      modeEl.appendChild(renderConfigure(store));
    }
  };

  const popover = mountVanillaPopover({
    triggerEl: trigger,
    open,
    align: "start",
    container: options.container,
    contentAttributes: { "data-bases-view-config": "" },
    className:
      "z-50 rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-0 shadow-[var(--sat-shadow-lg)] outline-hidden",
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
      targetView = "";
      newViewName = "";
      newViewLayout = "cards";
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

  disposables.add(
    effect(() => {
      options.result.get();
      if (disposed) return;
      paintTrigger();
      if (!open || !contentRoot) return;
      const activeEl = document.activeElement;
      if (activeEl instanceof HTMLInputElement && contentRoot.contains(activeEl)) {
        return;
      }
      renderContent();
    }).dispose,
  );

  return {
    element: trigger,
    disposables,
    setOpen,
    setViewType(next: string) {
      if (disposed || next === viewType) return;
      viewType = next;
      paintTrigger();
      if (open && contentRoot) renderContent();
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      disposables.dispose();
    },
  };
}
