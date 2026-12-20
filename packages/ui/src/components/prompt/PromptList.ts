import {
  Virtualizer,
  elementScroll,
  observeElementOffset,
  observeElementRect,
  type VirtualItem,
} from "@tanstack/virtual-core";
import { ListReflow } from "../../lib/listReflow";
import type { PromptScrollRequest } from "./PromptNav";

export interface PromptRowViewState<Item> {
  item: Item;
  index: number;
  optionId: string;
  selected: boolean;
}

export interface PromptRowHandle<Item> {
  element: HTMLElement;
  update?(state: PromptRowViewState<Item>): void;
  destroy?(): void;
}

export interface PromptExtraRowView {
  key: string;
  optionId: string;
  element: HTMLElement;
  update(selected: boolean): void;
}

export interface PromptListOptions<Item> {
  id: string;
  ariaLabel: string;
  maxHeight?: number;
  estimateSize?: number;
  getItemKey(item: Item): string;
  createRow(
    state: PromptRowViewState<Item> & { select: (event?: Event) => void },
  ): PromptRowHandle<Item>;
  onSelect?: (item: Item, index: number, event?: Event) => void;
  onHoverIndex?: (index: number) => void;
}

export interface PromptListState<Item> {
  items: readonly Item[];
  selectedIndex: number;
  scrollRequest?: PromptScrollRequest | null;
  extras?: readonly PromptExtraRowView[];
  emptyText?: string;
  reflowEnabled?: boolean;
  /** Change token that updates row content even when item identities stay equal. */
  version?: string | number | null;
}

interface RowRecord<Item> {
  key: string;
  wrapper: HTMLDivElement;
  handle: PromptRowHandle<Item>;
  item: Item;
  index: number;
  optionId: string;
  selected: boolean;
}

interface ExtraRecord {
  key: string;
  wrapper: HTMLDivElement;
  view: PromptExtraRowView;
  selected: boolean;
}

const EMISSIVE_STYLE = {
  position: "absolute",
  top: "0px",
  left: "0px",
  width: "100%",
} as const;

export class PromptList<Item> {
  readonly element: HTMLDivElement;
  private readonly options: PromptListOptions<Item>;
  private readonly virtualizer: Virtualizer<HTMLDivElement, HTMLDivElement>;
  private readonly detachVirtualizer: () => void;
  private readonly reflow = new ListReflow();
  private readonly rows = new Map<string, RowRecord<Item>>();
  private readonly extras = new Map<string, ExtraRecord>();
  private readonly wrapperIndex = new WeakMap<Element, number>();
  private readonly maxHeight: number;
  private spacer: HTMLDivElement | null = null;
  private contentWrap: HTMLDivElement | null = null;
  private emptyEl: HTMLDivElement | null = null;
  private extrasWrap: HTMLDivElement | null = null;
  private emptyTextEl: HTMLParagraphElement | null = null;
  private items: readonly Item[] = [];
  private keys: string[] = [];
  private selectedIndex = -1;
  private extrasList: readonly PromptExtraRowView[] = [];
  private emptyText = "No results found";
  private reflowEnabled = true;
  private lastReflowSignature: string | null = null;
  private lastReflowEnabled: boolean | null = null;
  private lastScrollRequest: PromptScrollRequest | null = null;
  private lastScrollRows = -1;
  private requestControlled = true;
  private rowVersion: string | number | null | undefined = undefined;
  private forceRowUpdate = false;
  private patching = false;
  private pendingPatch = false;
  private lastSelectedForResize = -1;
  private resizeObserver: ResizeObserver | null = null;
  private resizeFrame: number | null = null;
  private readonly onPointerMove = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    const index = this.hoverIndexAt(event.target);
    if (index !== null) this.options.onHoverIndex?.(index);
  };
  private readonly onMouseMove = (event: MouseEvent) => {
    const index = this.hoverIndexAt(event.target);
    if (index !== null) this.options.onHoverIndex?.(index);
  };

  constructor(options: PromptListOptions<Item>) {
    this.options = options;
    this.maxHeight = options.maxHeight ?? 320;
    this.element = document.createElement("div");
    this.element.tabIndex = -1;
    this.element.id = options.id;
    this.element.setAttribute("role", "listbox");
    this.element.setAttribute("aria-label", options.ariaLabel);
    this.element.className =
      "min-h-0 shrink overflow-y-auto overflow-x-hidden basalt-slim-scroll [scrollbar-gutter:stable]";
    this.element.style.maxHeight = `${this.maxHeight}px`;
    const estimateSize = options.estimateSize ?? 40;
    this.virtualizer = new Virtualizer<HTMLDivElement, HTMLDivElement>({
      count: 0,
      getScrollElement: () => this.element,
      estimateSize: () => estimateSize,
      measureElement: (element) =>
        Math.max(estimateSize, element.getBoundingClientRect().height),
      overscan: 8,
      paddingStart: 4,
      paddingEnd: 4,
      initialRect: { width: 600, height: this.maxHeight },
      observeElementRect,
      observeElementOffset,
      scrollToFn: elementScroll,
      onChange: () => this.handleVirtualizerChange(),
    });
    this.element.addEventListener("pointermove", this.onPointerMove);
    this.element.addEventListener("mousemove", this.onMouseMove);
    this.patch();
    this.detachVirtualizer = this.virtualizer._didMount();
    this.virtualizer._willUpdate();
    this.installResizeObserver();
  }

  private handleVirtualizerChange(): void {
    if (this.patching) {
      this.pendingPatch = true;
      return;
    }
    this.patch();
    let guard = 0;
    while (this.pendingPatch && guard < 8) {
      this.pendingPatch = false;
      this.patch();
      guard += 1;
    }
  }

  private setCount(count: number): void {
    this.virtualizer.setOptions({ ...this.virtualizer.options, count });
  }

  private syncScrollRect(): void {
    const width = Math.round(this.element.offsetWidth);
    const height = Math.round(this.element.offsetHeight);
    if (width === 0 && height === 0) return;
    const rect = this.virtualizer.scrollRect;
    if (rect?.width === width && rect.height === height) return;
    this.virtualizer.scrollRect = { width, height };
  }

  private resetScroll(): void {
    this.virtualizer.scrollOffset = 0;
    this.virtualizer.isScrolling = false;
    // The canonical Virtualizer keeps scrollAdjustments private and resets it
    // only from its scroll observer; a programmatic empty-list reset clears it
    // alongside the public offset to preserve the previous list semantics.
    (this.virtualizer as unknown as { scrollAdjustments: number }).scrollAdjustments = 0;
    if (this.element.scrollTop !== 0) this.element.scrollTop = 0;
    this.virtualizer.scrollToOffset(0);
    this.virtualizer.calculateRange();
  }

  private hoverIndexAt(target: EventTarget | null): number | null {
    if (!(target instanceof Element)) return null;
    let node: Element | null = target;
    while (node && node !== this.element) {
      const index = this.wrapperIndex.get(node);
      if (index !== undefined) return index;
      node = node.parentElement;
    }
    return null;
  }

  private selectByKey(key: string, event?: Event): void {
    const record = this.rows.get(key);
    if (!record) return;
    this.options.onSelect?.(record.item, record.index, event);
  }

  private ensureContentStructure(itemsEmpty: boolean): void {
    if (itemsEmpty) {
      if (this.contentWrap) {
        this.contentWrap.remove();
        this.contentWrap = null;
        this.spacer = null;
      }
      if (!this.emptyEl) {
        this.emptyEl = document.createElement("div");
        this.emptyEl.className =
          "px-4 py-8 text-center sat-type-body text-[var(--sat-text-muted)]";
        this.emptyTextEl = document.createElement("p");
        this.emptyEl.appendChild(this.emptyTextEl);
        this.emptyTextEl.textContent = this.emptyText;
        this.element.insertBefore(this.emptyEl, this.extrasWrap);
      } else if (this.emptyTextEl && this.emptyTextEl.textContent !== this.emptyText) {
        this.emptyTextEl.textContent = this.emptyText;
      }
      return;
    }
    if (this.emptyEl) {
      this.emptyEl.remove();
      this.emptyEl = null;
      this.emptyTextEl = null;
    }
    if (!this.contentWrap) {
      this.contentWrap = document.createElement("div");
      this.contentWrap.className = "px-2";
      this.spacer = document.createElement("div");
      this.spacer.style.position = "relative";
      this.spacer.style.width = "100%";
      this.contentWrap.appendChild(this.spacer);
      this.element.insertBefore(this.contentWrap, this.extrasWrap);
    }
  }

  private reconcileExtras(): void {
    if (this.extrasList.length === 0) {
      if (this.extrasWrap) {
        this.extrasWrap.remove();
        this.extrasWrap = null;
      }
      for (const record of this.extras.values()) {
        this.wrapperIndex.delete(record.wrapper);
        record.wrapper.remove();
      }
      this.extras.clear();
      return;
    }
    if (!this.extrasWrap) {
      this.extrasWrap = document.createElement("div");
      this.extrasWrap.className = "px-2";
      this.element.appendChild(this.extrasWrap);
    }
    const activeKeys = new Set<string>();
    this.extrasList.forEach((view, extraIndex) => {
      activeKeys.add(view.key);
      let record = this.extras.get(view.key);
      if (!record) {
        const wrapper = document.createElement("div");
        wrapper.appendChild(view.element);
        record = { key: view.key, wrapper, view, selected: false };
        this.extras.set(view.key, record);
        this.extrasWrap!.appendChild(wrapper);
      } else {
        record.view = view;
        if (record.wrapper.firstChild !== view.element) {
          record.wrapper.replaceChildren(view.element);
        }
      }
      const rowIndex = this.items.length + extraIndex;
      this.wrapperIndex.set(record.wrapper, rowIndex);
      const selected = this.selectedIndex === rowIndex;
      if (selected !== record.selected) {
        record.selected = selected;
        view.update(selected);
      }
    });
    for (const [key, record] of this.extras) {
      if (activeKeys.has(key)) continue;
      this.wrapperIndex.delete(record.wrapper);
      record.wrapper.remove();
      this.extras.delete(key);
    }
    let cursor = this.extrasWrap.firstElementChild;
    for (const view of this.extrasList) {
      const record = this.extras.get(view.key);
      if (!record) continue;
      if (record.wrapper !== cursor) {
        this.extrasWrap.insertBefore(record.wrapper, cursor);
      } else {
        cursor = cursor?.nextElementSibling ?? null;
      }
    }
  }

  private reconcileRows(virtualItems: VirtualItem[]): void {
    const activeKeys = new Set<string>();
    const createdRows: RowRecord<Item>[] = [];
    const ordered: Array<{ record: RowRecord<Item>; start: number; index: number }> = [];
    for (const vItem of virtualItems) {
      const item = this.items[vItem.index];
      const key = this.keys[vItem.index];
      if (item === undefined || key === undefined) continue;
      activeKeys.add(key);
      const optionId = `${this.options.id}-item-${vItem.index}`;
      const selected = vItem.index === this.selectedIndex;
      let record = this.rows.get(key);
      if (!record) {
        const handle = this.options.createRow({
          item,
          index: vItem.index,
          optionId,
          selected,
          select: (event?: Event) => this.selectByKey(key, event),
        });
        const wrapper = document.createElement("div");
        wrapper.dataset.index = String(vItem.index);
        wrapper.dataset.reflowKey = key;
        Object.assign(wrapper.style, EMISSIVE_STYLE);
        wrapper.style.transform = `translateY(${vItem.start}px)`;
        wrapper.appendChild(handle.element);
        record = {
          key,
          wrapper,
          handle,
          item,
          index: vItem.index,
          optionId,
          selected,
        };
        this.rows.set(key, record);
        this.spacer!.appendChild(wrapper);
        createdRows.push(record);
      } else {
        const changed =
          this.forceRowUpdate ||
          record.item !== item ||
          record.index !== vItem.index ||
          record.optionId !== optionId ||
          record.selected !== selected;
        record.wrapper.dataset.index = String(vItem.index);
        wrapperTransform(record.wrapper, vItem.start);
        if (changed) {
          record.item = item;
          record.index = vItem.index;
          record.optionId = optionId;
          record.selected = selected;
          record.handle.update?.({
            item,
            index: vItem.index,
            optionId,
            selected,
          });
        }
      }
      ordered.push({ record, start: vItem.start, index: vItem.index });
    }

    for (const [key, record] of this.rows) {
      if (activeKeys.has(key)) continue;
      record.handle.destroy?.();
      record.wrapper.remove();
      this.rows.delete(key);
    }
    this.virtualizer.measureElement(null);

    if (this.spacer) {
      let position = 0;
      for (const entry of ordered) {
        const target = this.spacer.children[position] ?? null;
        if (target !== entry.record.wrapper) {
          this.spacer.insertBefore(entry.record.wrapper, target);
        }
        position += 1;
      }
    }

    for (const entry of ordered) {
      this.wrapperIndex.set(entry.record.wrapper, entry.index);
    }
    // Match the React virtualizer's ref semantics: a wrapper is measured when
    // it mounts, not again merely because a filter moved its index.
    for (const record of createdRows) {
      this.virtualizer.measureElement(record.wrapper);
    }
  }

  private updateAria(): void {
    let active: string | undefined;
    if (this.selectedIndex >= 0 && this.selectedIndex < this.items.length) {
      active = `${this.options.id}-item-${this.selectedIndex}`;
    } else {
      const extraIndex = this.selectedIndex - this.items.length;
      const extra = this.extrasList[extraIndex];
      if (extra) active = extra.optionId;
    }
    if (active === undefined) this.element.removeAttribute("aria-activedescendant");
    else this.element.setAttribute("aria-activedescendant", active);
  }

  private scrollToRow(index: number): void {
    const totalRows = this.items.length + this.extrasList.length;
    if (index < 0 || index >= totalRows) return;
    if (index < this.items.length) {
      const range = this.virtualizer.calculateRange();
      const inView =
        range !== null && index >= range.startIndex && index <= range.endIndex;
      if (!inView) this.virtualizer.scrollToIndex(index, { align: "auto" });
      return;
    }
    const extra = this.extrasList[index - this.items.length];
    const record = extra ? this.extras.get(extra.key) : undefined;
    const wrapper = record?.wrapper;
    if (!wrapper) return;
    if (typeof wrapper.scrollIntoView === "function") {
      wrapper.scrollIntoView({ block: "nearest" });
      return;
    }
    const container = this.element;
    const offsets = container.getBoundingClientRect?.();
    const rowRect = wrapper.getBoundingClientRect?.();
    if (!offsets || !rowRect) return;
    if (rowRect.bottom > offsets.bottom) {
      container.scrollTop += rowRect.bottom - offsets.bottom;
    } else if (rowRect.top < offsets.top) {
      container.scrollTop -= offsets.top - rowRect.top;
    }
  }

  private ensureSelectedVisible(): void {
    const index = this.lastSelectedForResize;
    const totalRows = this.items.length + this.extrasList.length;
    if (index < 0 || index >= totalRows) return;
    if (index < this.items.length) {
      const range = this.virtualizer.calculateRange();
      if (
        range &&
        index >= range.startIndex &&
        index <= range.endIndex
      ) {
        return;
      }
    }
    this.scrollToRow(index);
  }

  private installResizeObserver(): void {
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (typeof requestAnimationFrame !== "function") return;
      if (this.resizeFrame !== null) cancelAnimationFrame(this.resizeFrame);
      this.resizeFrame = requestAnimationFrame(() => {
        this.resizeFrame = null;
        this.ensureSelectedVisible();
      });
    });
    observer.observe(this.element);
    this.resizeObserver = observer;
  }

  private patch(): void {
    this.patching = true;
    try {
      const itemsEmpty = this.items.length === 0;
      this.ensureContentStructure(itemsEmpty);
      if (!itemsEmpty && this.spacer) {
        this.spacer.style.height = `${this.virtualizer.getTotalSize()}px`;
      } else if (this.contentWrap) {
        this.contentWrap.remove();
        this.contentWrap = null;
        this.spacer = null;
      }
      this.reconcileExtras();
      const virtualItems = itemsEmpty ? [] : this.virtualizer.getVirtualItems();
      if (!itemsEmpty) this.reconcileRows(virtualItems);
      else {
        for (const [key, record] of this.rows) {
          record.handle.destroy?.();
          record.wrapper.remove();
          this.rows.delete(key);
        }
        this.virtualizer.measureElement(null);
      }
      this.updateAria();
    } finally {
      this.patching = false;
    }

    const enabledSignature = `${this.keys.join("\u0000")}|${this.reflowEnabled ? 1 : 0}`;
    const enabled = this.reflowEnabled;
    if (
      enabledSignature !== this.lastReflowSignature ||
      enabled !== this.lastReflowEnabled
    ) {
      this.lastReflowSignature = enabledSignature;
      this.lastReflowEnabled = enabled;
      this.reflow.setEnabled(enabled);
      this.reflow.sync(this.element, this.keys);
    }
  }

  update(state: PromptListState<Item>): void {
    const itemsChanged = state.items !== this.items;
    const extras = state.extras ?? [];
    const emptyText = state.emptyText ?? "No results found";
    this.items = state.items;
    this.selectedIndex = state.selectedIndex;
    this.lastSelectedForResize = state.selectedIndex;
    this.emptyText = emptyText;
    this.reflowEnabled = state.reflowEnabled ?? true;
    this.extrasList = extras;
    this.forceRowUpdate = state.version !== this.rowVersion;
    this.rowVersion = state.version;
    this.keys = itemsChanged
      ? state.items.map((item) => this.options.getItemKey(item))
      : this.keys;
    this.requestControlled = state.scrollRequest !== undefined;
    if (state.items.length === 0) this.resetScroll();
    this.syncScrollRect();

    this.patching = true;
    try {
      if (itemsChanged) {
        this.setCount(state.items.length);
      }
      this.patch();
    } finally {
      this.patching = false;
    }
    let guard = 0;
    while (this.pendingPatch && guard < 8) {
      this.pendingPatch = false;
      this.patch();
      guard += 1;
    }

    const totalRows = this.items.length + this.extrasList.length;
    if (this.requestControlled) {
      const request = state.scrollRequest ?? null;
      if (
        request &&
        (request !== this.lastScrollRequest || totalRows !== this.lastScrollRows)
      ) {
        this.lastScrollRequest = request;
        this.lastScrollRows = totalRows;
        this.scrollToRow(request.index);
      } else if (!request) {
        this.lastScrollRequest = null;
        this.lastScrollRows = totalRows;
      }
    } else if (
      this.selectedIndex >= 0 &&
      this.selectedIndex < totalRows &&
      this.selectedIndex !== this.lastScrollRequest?.index
    ) {
      this.scrollToRow(this.selectedIndex);
    }
  }

  destroy(): void {
    this.detachVirtualizer();
    this.reflow.dispose();
    this.element.removeEventListener("pointermove", this.onPointerMove);
    this.element.removeEventListener("mousemove", this.onMouseMove);
    this.resizeObserver?.disconnect();
    if (this.resizeFrame !== null) cancelAnimationFrame(this.resizeFrame);
    for (const record of this.rows.values()) {
      record.handle.destroy?.();
      record.wrapper.remove();
    }
    this.rows.clear();
    this.virtualizer.measureElement(null);
    for (const record of this.extras.values()) record.wrapper.remove();
    this.extras.clear();
    this.element.remove();
  }
}

function wrapperTransform(wrapper: HTMLDivElement, start: number): void {
  wrapper.style.transform = `translateY(${start}px)`;
}

export function createPromptList<Item>(
  options: PromptListOptions<Item>,
): PromptList<Item> {
  return new PromptList(options);
}
