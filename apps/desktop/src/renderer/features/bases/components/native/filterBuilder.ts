/**
 * Native Vanilla TS + Signals Bases filter builder popover (ADR-0151).
 * Two explicit scopes (This view / All views), per-scope debounce with
 * immediate-commit cancellation, invalid-state protection and agent parity.
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaPopover,
} from "@workspace/ui/components/ui/vanilla-primitive";
import {
  DisposableStore,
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

type Scope = "view" | "global";

function countLeafRules(group: FilterGroupNode): number {
  let count = 0;
  for (const item of group.items) {
    if (item.kind === "group") count += countLeafRules(item);
    else count += 1;
  }
  return count;
}

function sameSerialized(a: FilterGroupNode, b: FilterGroupNode): boolean {
  return (
    JSON.stringify(serializeFilterGroup(a)) ===
    JSON.stringify(serializeFilterGroup(b))
  );
}

export function mountFilterBuilderPopover(
  options: NativeFilterBuilderOptions,
): NativeFilterBuilderHandle {
  const disposables = new DisposableStore();
  let open = Boolean(options.defaultOpen);
  let activeScope: Scope = "view";
  let pendingFocusRuleId: string | null = null;
  let lastScrollTop = 0;
  let disposed = false;

  const initialResult = options.result.get();
  const globalGroup = signal<FilterGroupNode>(
    parseFilterValue(initialResult?.global_filters),
  );
  const viewGroup = signal<FilterGroupNode>(
    parseFilterValue(initialResult?.view_state.filters),
  );
  const groupFor = (scope: Scope) =>
    scope === "global" ? globalGroup.get() : viewGroup.get();
  const setGroupFor = (scope: Scope, group: FilterGroupNode) => {
    if (scope === "global") globalGroup.set(group);
    else viewGroup.set(group);
  };
  let lastGlobalRaw = initialResult?.global_filters;
  let lastViewRaw = initialResult?.view_state.filters;
  const pending: Record<Scope, ReturnType<typeof setTimeout> | null> = {
    view: null,
    global: null,
  };
  let contentDisposables: DisposableStore | null = null;
  let activeContentEl: HTMLDivElement | null = null;

  disposables.add(() => {
    disposed = true;
    for (const scope of ["view", "global"] as const) {
      if (pending[scope]) clearTimeout(pending[scope]);
      pending[scope] = null;
    }
  });

  const triggerEl = document.createElement("button");
  triggerEl.type = "button";
  triggerEl.className =
    "inline-flex h-6 cursor-pointer items-center gap-1 rounded-[var(--sat-radius-sm)] px-2 sat-type-compact text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]";
  const filterIcon = createIconSvg("filter", { size: 13 });
  const triggerLabel = document.createElement("span");
  triggerLabel.textContent = "Filter";
  const countBadge = document.createElement("span");
  countBadge.className = "sat-type-micro text-[var(--sat-text-muted)]";
  const warnBadge = document.createElement("span");
  warnBadge.className = "sat-type-micro text-[var(--sat-state-danger)]";
  warnBadge.textContent = "!";
  if (filterIcon) triggerEl.append(filterIcon);
  triggerEl.append(triggerLabel, countBadge, warnBadge);

  const updateTrigger = () => {
    const view = viewGroup.get();
    const global = globalGroup.get();
    const total = countLeafRules(view) + countLeafRules(global);
    countBadge.textContent = total > 0 ? `(${total})` : "";
    const invalid =
      hasInvalidFilterExpression(view) || hasInvalidFilterExpression(global);
    warnBadge.hidden = !invalid;
    const label = invalid
      ? `Filter (${total}) — invalid filter not applied`
      : total > 0
        ? `Filter (${total})`
        : "Filter";
    triggerEl.setAttribute("aria-label", label);
  };

  const commit = (scope: Scope, group: FilterGroupNode) => {
    if (disposed || hasInvalidFilterExpression(group)) return;
    const serialized = serializeFilterGroup(group);
    const payload: ExtendedBaseConfigPatch =
      scope === "global"
        ? { global_filters: serialized }
        : { filters: serialized };
    void options.patch(payload).catch((err: unknown) => {
      if (!disposed) options.onNotice(String(err));
    });
  };

  const cancelPending = (scope: Scope) => {
    if (pending[scope]) {
      clearTimeout(pending[scope]);
      pending[scope] = null;
    }
  };

  const applyPatch = (
    scope: Scope,
    nextGroup: FilterGroupNode,
    debounce: boolean,
  ) => {
    setGroupFor(scope, nextGroup);
    cancelPending(scope);
    updateTrigger();
    if (hasInvalidFilterExpression(nextGroup)) return;
    if (debounce) {
      pending[scope] = setTimeout(() => {
        pending[scope] = null;
        if (!disposed) commit(scope, groupFor(scope));
      }, 200);
    } else {
      commit(scope, nextGroup);
    }
  };

  const resultEffect = effect(() => {
    const res = options.result.get();
    let changed = false;
    if (res?.global_filters !== lastGlobalRaw) {
      lastGlobalRaw = res?.global_filters;
      const next = parseFilterValue(res?.global_filters);
      const local = globalGroup.get();
      if (
        !pending.global &&
        !hasInvalidFilterExpression(local) &&
        !sameSerialized(next, local)
      ) {
        globalGroup.set(next);
        changed = true;
      }
    }
    if (res?.view_state.filters !== lastViewRaw) {
      lastViewRaw = res?.view_state.filters;
      const next = parseFilterValue(res?.view_state.filters);
      const local = viewGroup.get();
      if (
        !pending.view &&
        !hasInvalidFilterExpression(local) &&
        !sameSerialized(next, local)
      ) {
        viewGroup.set(next);
        changed = true;
      }
    }
    if (changed) {
      updateTrigger();
      renderContent();
    }
  });
  disposables.add(() => resultEffect.dispose());

  const buildScopeTabs = (store: DisposableStore): HTMLElement => {
    const tabs = document.createElement("div");
    tabs.setAttribute("role", "tablist");
    tabs.setAttribute("aria-label", "Filter scopes");
    tabs.className =
      "flex items-center gap-1 border-b border-[var(--sat-layout-border)] px-2 py-1.5";
    const defs: Array<{ id: Scope; label: string }> = [
      { id: "view", label: "This view" },
      { id: "global", label: "All views" },
    ];
    for (const def of defs) {
      const group = groupFor(def.id);
      const invalid = hasInvalidFilterExpression(group);
      const active = activeScope === def.id;
      const tab = mountVanillaButton({
        type: "button",
        className: active
          ? "inline-flex h-6 cursor-pointer items-center gap-1 rounded-[var(--sat-radius-sm)] bg-[var(--sat-surface-3)] px-2 sat-type-compact font-medium text-[var(--sat-text-primary)]"
          : "inline-flex h-6 cursor-pointer items-center gap-1 rounded-[var(--sat-radius-sm)] px-2 sat-type-compact text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
        attributes: {
          role: "tab",
          "aria-selected": active,
          "data-filter-scope": def.id,
        },
        onClick: () => {
          if (activeScope === def.id) return;
          activeScope = def.id;
          renderContent();
        },
      });
      const label = document.createElement("span");
      label.textContent = `${def.label} (${countLeafRules(group)})`;
      tab.element.appendChild(label);
      if (invalid) {
        const warn = document.createElement("span");
        warn.className = "text-[var(--sat-state-danger)]";
        warn.setAttribute("aria-label", "Invalid filter");
        warn.textContent = "!";
        tab.element.appendChild(warn);
      }
      store.add(() => tab.destroy());
      tabs.appendChild(tab.element);
    }
    return tabs;
  };

  const renderContent = () => {
    const content = activeContentEl;
    if (!content) return;
    contentDisposables?.dispose();
    const store = new DisposableStore();
    contentDisposables = store;
    const priorScroll = content.querySelector<HTMLElement>(".filter-scroll");
    if (priorScroll) lastScrollTop = priorScroll.scrollTop;
    content.replaceChildren();

    const scroll = document.createElement("div");
    scroll.className = "filter-scroll flex max-h-[70vh] flex-col overflow-y-auto";
    const activeGroup = groupFor(activeScope);
    const tabBar = buildScopeTabs(store);
    if (activeGroup.items.length > 0) {
      const clearBtn = mountVanillaButton({
        type: "button",
        className:
          "ml-auto inline-flex h-5 cursor-pointer items-center rounded-[var(--sat-radius-sm)] px-1.5 sat-type-micro text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
        onClick: () => {
          const latest = groupFor(activeScope);
          applyPatch(activeScope, { ...latest, items: [] }, false);
          renderContent();
        },
      });
      clearBtn.element.textContent = "Clear";
      store.add(() => clearBtn.destroy());
      tabBar.appendChild(clearBtn.element);
    }
    scroll.appendChild(tabBar);

    const editorHost = document.createElement("div");
    editorHost.className = "px-2.5 py-2";
    editorHost.appendChild(
      renderFilterGroupEditor({
        store,
        group: activeGroup,
        scope: activeScope,
        isRoot: true,
        result: options.result.get(),
        container: options.container,
        listFolders: options.listFolders,
        getLatestRoot: groupFor,
        applyPatch,
        rerender: renderContent,
        requestFocus: (ruleId) => {
          pendingFocusRuleId = ruleId;
        },
      }),
    );
    scroll.appendChild(editorHost);
    content.appendChild(scroll);

    scroll.scrollTop = lastScrollTop;
    if (pendingFocusRuleId) {
      const rule = content.querySelector<HTMLElement>(
        `[data-filter-rule-id="${pendingFocusRuleId}"]`,
      );
      const target = rule?.querySelector<HTMLElement>(
        'input[aria-label="Filter value"]',
      ) ?? rule?.querySelector<HTMLElement>("input, button");
      pendingFocusRuleId = null;
      target?.focus();
    }
  };

  const popover = mountVanillaPopover({
    triggerEl,
    open,
    align: "end",
    container: options.container,
    className:
      "z-50 min-w-[320px] max-w-[calc(100vw-24px)] rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-0 shadow-[var(--sat-shadow-lg)] outline-hidden",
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

  updateTrigger();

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
