/**
 * Native Vanilla TS + Signal + vanilla-primitive Bases filter builder popover
 * (T38 / #637 proof slice, ADR-0151). Delegates suggestion inputs and recursive
 * group editing to sibling modules to stay under the file-size budget.
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaPopover,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { bindText } from "@workspace/ui/lib/dom-signals";
import {
  DisposableStore,
  computed,
  effect,
  signal,
  type ReadonlySignal,
} from "@workspace/utils/pure";
import {
  hasInvalidFilterExpression,
  parseFilterValue,
  serializeFilterGroup,
} from "../../lib/table";
import type {
  BaseResult,
  ExtendedBaseConfigPatch,
  FilterGroupNode,
} from "../../types";
import { renderFilterGroupEditor } from "./filterGroupEditor";

export {
  mountFilterValueInput,
  type NativeFilterValueInputOptions,
} from "./filterValueInput";

export interface NativeFilterBuilderOptions {
  readonly result: ReadonlySignal<BaseResult | null>;
  readonly patch: (change: ExtendedBaseConfigPatch) => Promise<void>;
  readonly onNotice: (message: string) => void;
  readonly listFolders?: () => string[];
  readonly container?: HTMLElement;
  readonly defaultOpen?: boolean;
}

export interface NativeFilterBuilderHandle {
  readonly element: HTMLElement;
  readonly disposables: DisposableStore;
  setOpen(open: boolean): void;
  destroy(): void;
}

export function mountFilterBuilderPopover(
  options: NativeFilterBuilderOptions,
): NativeFilterBuilderHandle {
  const disposables = new DisposableStore();
  let open = Boolean(options.defaultOpen);
  const allViewsExpanded = signal(false);
  const thisViewExpanded = signal(true);

  const initialResult = options.result.get();
  const globalGroup = signal<FilterGroupNode>(
    parseFilterValue(initialResult?.global_filters),
  );
  const viewGroup = signal<FilterGroupNode>(
    parseFilterValue(initialResult?.view_state.filters),
  );
  let lastGlobalRaw = initialResult?.global_filters;
  let lastViewRaw = initialResult?.view_state.filters;
  let patchTimer: ReturnType<typeof setTimeout> | null = null;
  let contentDisposables: DisposableStore | null = null;
  let activeContentEl: HTMLDivElement | null = null;
  let disposed = false;

  disposables.add(() => {
    disposed = true;
    if (patchTimer) clearTimeout(patchTimer);
  });

  const activeCount = computed(
    () => globalGroup.get().items.length + viewGroup.get().items.length,
  );

  const applyPatch = (
    scope: "global" | "view",
    nextGroup: FilterGroupNode,
    debounce: boolean,
  ) => {
    if (scope === "global") globalGroup.set(nextGroup);
    else viewGroup.set(nextGroup);
    if (hasInvalidFilterExpression(nextGroup)) return;
    const commit = () => {
      if (disposed) return;
      const serialized = serializeFilterGroup(nextGroup);
      const payload: ExtendedBaseConfigPatch =
        scope === "global"
          ? { global_filters: serialized }
          : { filters: serialized };
      void options.patch(payload).catch((err: unknown) => {
        if (!disposed) options.onNotice(String(err));
      });
    };
    if (patchTimer) clearTimeout(patchTimer);
    if (debounce) patchTimer = setTimeout(commit, 200);
    else commit();
  };

  const sameSerialized = (a: FilterGroupNode, b: FilterGroupNode) =>
    JSON.stringify(serializeFilterGroup(a)) ===
    JSON.stringify(serializeFilterGroup(b));

  const resultEffect = effect(() => {
    const res = options.result.get();
    let changed = false;
    if (res?.global_filters !== lastGlobalRaw) {
      lastGlobalRaw = res?.global_filters;
      const next = parseFilterValue(res?.global_filters);
      if (!sameSerialized(next, globalGroup.get())) {
        globalGroup.set(next);
        changed = true;
      }
    }
    if (res?.view_state.filters !== lastViewRaw) {
      lastViewRaw = res?.view_state.filters;
      const next = parseFilterValue(res?.view_state.filters);
      if (!sameSerialized(next, viewGroup.get())) {
        viewGroup.set(next);
        changed = true;
      }
    }
    if (changed && activeContentEl) renderContent();
  });
  disposables.add(() => resultEffect.dispose());

  const triggerEl = document.createElement("button");
  triggerEl.type = "button";
  const filterIcon = createIconSvg("filter", { size: 13 });
  const triggerLabel = document.createElement("span");
  triggerLabel.textContent = "Filter";
  const countBadge = document.createElement("span");
  countBadge.className = "sat-type-micro text-[var(--sat-text-muted)]";
  bindText(
    countBadge,
    () => (activeCount.get() > 0 ? `(${activeCount.get()})` : ""),
    disposables,
  );
  if (filterIcon) triggerEl.append(filterIcon);
  triggerEl.append(triggerLabel, countBadge);

  const renderContent = () => {
    const content = activeContentEl;
    if (!content) return;
    contentDisposables?.dispose();
    const store = new DisposableStore();
    contentDisposables = store;
    content.replaceChildren();

    const wrapper = document.createElement("div");
    wrapper.className = "flex flex-col";

    const buildSection = (
      titleText: string,
      expandedSig: typeof allViewsExpanded,
      scope: "global" | "view",
      groupSig: typeof globalGroup,
      bordered: boolean,
    ) => {
      const section = document.createElement("div");
      section.className = bordered
        ? "flex flex-col gap-1 border-b border-[var(--sat-layout-border)] px-2.5 py-2"
        : "flex flex-col gap-1 p-2.5";

      const toggleBtn = mountVanillaButton({
        type: "button",
        className:
          "flex w-full cursor-pointer items-center justify-between rounded-[var(--sat-radius-sm)] px-1 py-1 sat-type-label font-medium text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)]",
        attributes: { "aria-expanded": expandedSig.get() },
        onClick: () => {
          expandedSig.set(!expandedSig.get());
          renderContent();
        },
      });
      const label = document.createElement("span");
      label.textContent = titleText;
      const chev = createIconSvg(
        expandedSig.get() ? "chevron-down" : "chevron-right",
        { size: 12 },
      );
      toggleBtn.element.append(label);
      if (chev) toggleBtn.element.append(chev);
      store.add(() => toggleBtn.destroy());
      section.appendChild(toggleBtn.element);

      if (expandedSig.get()) {
        const g = groupSig.get();
        section.appendChild(
          renderFilterGroupEditor({
            store,
            group: g,
            scope,
            isRoot: true,
            result: options.result.get(),
            container: options.container,
            listFolders: options.listFolders,
            getLatestRoot: (s) =>
              s === "global" ? globalGroup.get() : viewGroup.get(),
            applyPatch,
            rerender: renderContent,
          }),
        );
      }
      return section;
    };

    wrapper.append(
      buildSection("All views", allViewsExpanded, "global", globalGroup, true),
      buildSection("This view", thisViewExpanded, "view", viewGroup, false),
    );
    content.appendChild(wrapper);
  };

  const popover = mountVanillaPopover({
    triggerEl,
    open,
    align: "end",
    container: options.container,
    triggerClassName:
      "inline-flex h-6 cursor-pointer items-center gap-1 rounded-[var(--sat-radius-sm)] px-2 sat-type-compact text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
    className:
      "z-50 min-w-[300px] max-w-[calc(100vw-24px)] rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-0 shadow-[var(--sat-shadow-lg)] outline-hidden",
    onOpenChange: (nextOpen) => {
      open = nextOpen;
      popover.setOpen(nextOpen);
    },
    onContentChange: (content) => {
      activeContentEl = content;
      if (!content) {
        contentDisposables?.dispose();
        contentDisposables = null;
        return;
      }
      renderContent();
    },
  });

  disposables.add(() => {
    contentDisposables?.dispose();
    contentDisposables = null;
    popover.destroy();
    triggerEl.remove();
  });

  return {
    element: triggerEl,
    disposables,
    setOpen(nextOpen) {
      open = nextOpen;
      popover.setOpen(nextOpen);
    },
    destroy() {
      disposables.dispose();
    },
  };
}
