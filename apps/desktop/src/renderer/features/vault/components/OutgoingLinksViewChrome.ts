/**
 * Header, filter field, and error strip for the native Outgoing Links view
 * (ADR-0151). Keeps the main view module inside the renderer file budget.
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaInput,
  mountVanillaToggle,
  mountVanillaTooltip,
  type VanillaControl,
  type VanillaInputOptions,
} from "@workspace/ui/components/ui/vanilla-primitive";

const TOOLBAR_BUTTON_CLASS =
  "inline-flex size-6 items-center justify-center rounded-[var(--sat-radius-md)] text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] cursor-pointer select-none outline-hidden focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)] transition-colors";
const TOOLBAR_ACTIVE_CLASS =
  "bg-[var(--sat-surface-3)] text-[var(--sat-accent-primary)]";

export interface OutgoingChromeState {
  readonly linksCount: number;
  readonly searchOpen: boolean;
  readonly filtering: boolean;
  readonly filter: string;
  readonly allCollapsed: boolean;
  readonly linkError: string | null;
}

export interface OutgoingChromeCallbacks {
  onToggleFilter(): void;
  onFilterChange(value: string): void;
  onFilterEscape(): void;
  onFilterClear(): void;
  onToggleAll(): void;
}

export interface OutgoingChromeHandle {
  sync(state: OutgoingChromeState): void;
  destroy(): void;
}

export function mountOutgoingChrome(
  root: HTMLElement,
  bodyHost: HTMLElement,
  initialState: OutgoingChromeState,
  callbacks: OutgoingChromeCallbacks,
): OutgoingChromeHandle {
  let state = initialState;
  let disposed = false;
  let wasFilterShowing = false;

  const header = document.createElement("div");
  header.className =
    "flex h-8 shrink-0 items-center justify-between gap-2 px-2";
  const titleGroup = document.createElement("div");
  titleGroup.className = "flex min-w-0 items-center gap-1.5";
  const title = document.createElement("span");
  title.className =
    "truncate sat-type-body font-medium text-[var(--sat-text-primary)]";
  title.textContent = "Outgoing links";
  const countEl = document.createElement("span");
  countEl.setAttribute("data-testid", "outgoing-links-count");
  countEl.className =
    "shrink-0 sat-type-micro tabular-nums text-[var(--sat-text-muted)]";
  titleGroup.append(title, countEl);
  header.appendChild(titleGroup);

  const controls = document.createElement("div");
  controls.className = "flex shrink-0 items-center gap-0.5";
  const filterToggle = mountVanillaToggle({
    ariaLabel: "Toggle outgoing links filter",
    pressed: false,
    className: TOOLBAR_BUTTON_CLASS,
    onPressedChange: () => {
      if (!disposed) callbacks.onToggleFilter();
    },
  });
  const searchIcon = createIconSvg("search", { size: 14, stroke: 1.5 });
  if (searchIcon) filterToggle.element.appendChild(searchIcon);
  const filterTooltip = mountVanillaTooltip({
    triggerEl: filterToggle.element,
    text: "Filter outgoing links",
    side: "bottom",
    sideOffset: 4,
  });
  const collapseButton = mountVanillaButton({
    type: "button",
    ariaLabel: "Collapse all sections",
    className: TOOLBAR_BUTTON_CLASS,
    onClick: () => {
      if (!disposed) callbacks.onToggleAll();
    },
  });
  const collapseTooltip = mountVanillaTooltip({
    triggerEl: collapseButton.element,
    text: "Collapse all sections",
    side: "bottom",
    sideOffset: 4,
  });
  controls.append(filterToggle.element, collapseButton.element);
  header.appendChild(controls);

  const filterHost = document.createElement("div");
  filterHost.className = "shrink-0 px-2 pb-1.5";
  let filterWrap: HTMLDivElement | null = null;
  let filterInput: VanillaControl<VanillaInputOptions> | null = null;
  let filterClear: ReturnType<typeof mountVanillaButton> | null = null;

  const errorEl = document.createElement("p");
  errorEl.setAttribute("role", "alert");
  errorEl.className =
    "shrink-0 px-3 pb-1 sat-type-label text-[var(--sat-state-danger)]";

  let lastCount = -1;
  let lastSearchOpen: boolean | null = null;
  let lastFiltering: boolean | null = null;
  let lastFilter: string | null = null;
  let lastCollapsed: boolean | null = null;
  let lastError: string | null = null;

  root.insertBefore(header, bodyHost);

  const destroyFilterInput = (): void => {
    filterInput?.destroy();
    filterInput = null;
    filterClear?.destroy();
    filterClear = null;
    filterWrap?.remove();
    filterWrap = null;
  };

  const createFilterInput = (): void => {
    const wrap = document.createElement("div");
    wrap.className = "relative flex w-full items-center";
    const leading = document.createElement("span");
    leading.className =
      "pointer-events-none absolute left-2.5 flex items-center text-[var(--sat-text-muted)]";
    const leadingIcon = createIconSvg("search", { size: 13 });
    if (leadingIcon) leading.appendChild(leadingIcon);
    const input = mountVanillaInput({
      value: state.filter,
      ariaLabel: "Filter outgoing links",
      className:
        "h-8 w-full rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] pl-7 pr-7 sat-type-compact text-[var(--sat-text-primary)] outline-hidden focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)]",
      attributes: { placeholder: "Filter outgoing links…" },
      onValueChange: (value) => {
        if (!disposed) callbacks.onFilterChange(value);
      },
    });
    const inputEl = input.element as HTMLInputElement;
    inputEl.addEventListener("input", () => {
      if (!disposed) callbacks.onFilterChange(inputEl.value);
    });
    inputEl.addEventListener("change", () => {
      if (!disposed) callbacks.onFilterChange(inputEl.value);
    });
    inputEl.addEventListener("keydown", (event) => {
      if (!disposed && (event as KeyboardEvent).key === "Escape") {
        callbacks.onFilterEscape();
      }
    });
    const clear = mountVanillaButton({
      type: "button",
      ariaLabel: "Clear search",
      className:
        "absolute right-1.5 inline-flex size-5 items-center justify-center rounded-[var(--sat-radius-sm)] text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]",
      onClick: () => {
        if (disposed) return;
        callbacks.onFilterClear();
        input.update({ value: "" });
        inputEl.focus();
      },
    });
    const clearIcon = createIconSvg("close", { size: 12 });
    if (clearIcon) clear.element.appendChild(clearIcon);
    wrap.append(leading, inputEl, clear.element);
    filterWrap = wrap;
    filterInput = input;
    filterClear = clear;
    filterHost.replaceChildren(wrap);
  };

  const handle: OutgoingChromeHandle = {
    sync(next) {
      if (disposed) return;
      state = next;
      if (lastCount !== next.linksCount) {
        lastCount = next.linksCount;
        countEl.textContent = String(next.linksCount);
      }
      if (
        lastSearchOpen !== next.searchOpen ||
        lastFiltering !== next.filtering
      ) {
        filterToggle.update({
          pressed: next.searchOpen,
          className: `${
            next.searchOpen || next.filtering
              ? `${TOOLBAR_BUTTON_CLASS} ${TOOLBAR_ACTIVE_CLASS}`
              : TOOLBAR_BUTTON_CLASS
          }`,
        });
        filterTooltip.update({
          text: next.searchOpen
            ? "Hide outgoing links filter"
            : "Filter outgoing links",
        });
      }
      if (lastCollapsed !== next.allCollapsed) {
        lastCollapsed = next.allCollapsed;
        const label = next.allCollapsed
          ? "Expand all sections"
          : "Collapse all sections";
        const icon = createIconSvg(
          next.allCollapsed ? "fold-down" : "fold",
          { size: 14, stroke: 1.5 },
        );
        collapseButton.element.replaceChildren(...(icon ? [icon] : []));
        collapseButton.update({ ariaLabel: label });
        collapseTooltip.update({ text: label });
      }

      if (next.searchOpen) {
        if (filterHost.parentElement !== root) {
          root.insertBefore(filterHost, bodyHost);
        }
        if (!filterWrap) createFilterInput();
        if (lastFilter !== next.filter) {
          filterInput?.update({ value: next.filter });
        }
        if (filterClear) filterClear.element.hidden = next.filter.length === 0;
        if (!wasFilterShowing) filterInput?.element.focus();
      } else {
        destroyFilterInput();
        filterHost.remove();
      }
      wasFilterShowing = next.searchOpen;

      if (next.linkError) {
        if (lastError !== next.linkError) {
          errorEl.textContent = next.linkError;
          if (errorEl.parentElement !== root) {
            root.insertBefore(errorEl, bodyHost);
          }
        }
      } else {
        errorEl.remove();
        errorEl.textContent = "";
      }

      lastSearchOpen = next.searchOpen;
      lastFiltering = next.filtering;
      lastFilter = next.filter;
      lastError = next.linkError;
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      destroyFilterInput();
      filterHost.remove();
      filterToggle.destroy();
      filterTooltip.destroy();
      collapseButton.destroy();
      collapseTooltip.destroy();
      header.remove();
      errorEl.remove();
    },
  };
  handle.sync(initialState);
  return handle;
}
