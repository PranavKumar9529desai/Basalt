import { createIconSvg } from "../icons";
import { FilePickerController } from "./FilePickerController";
import { createPickerRow } from "./pickerRowDom";
import type {
  FilePickerProps,
  PickerCandidate,
  PickerControllerState,
} from "./types";
import { createPromptFooter } from "../prompt/PromptFooter";
import {
  createPromptHeader,
  type PromptHeader,
} from "../prompt/PromptHeader";
import {
  createPromptList,
  type PromptExtraRowView,
  type PromptList,
} from "../prompt/PromptList";
import { PromptNav, type PromptKeyEvent } from "../prompt/PromptNav";
import { createPromptShell, type PromptShell } from "../prompt/PromptShell";
import {
  mountVanillaButton,
  mountVanillaSegmentedControl,
  type VanillaSegmentedControl,
} from "../ui/vanilla-primitive";
import { buttonVariants } from "../ui/button";
import {
  segmentedControlIndicatorClassName,
  segmentedControlItemClassName,
  segmentedControlRootClassName,
} from "../ui/segmented-control";
import { cn } from "../../lib/utils";

export type FilePickerSurfaceOptions = Pick<
  FilePickerProps,
  "open" | "source" | "onConfirm" | "onClose" | "controller" | "maxWidth"
>;

const CREATE_ROW_CLASS = cn(
  buttonVariants({
    variant: "ghost",
    size: "default",
    className:
      "mx-2 my-0.5 h-[42px] w-[calc(100%-1rem)] justify-start gap-2 rounded-lg border-0 px-3",
  }),
);

interface CreateRowHandle {
  button: ReturnType<typeof mountVanillaButton>;
  view: PromptExtraRowView;
}

export class FilePickerSurface {
  private options: FilePickerSurfaceOptions;
  private readonly shell: PromptShell;
  private readonly header: PromptHeader;
  private readonly list: PromptList<PickerCandidate>;
  private readonly footer: ReturnType<typeof createPromptFooter>;
  private readonly nav: PromptNav;
  private controller: PickerControllerState;
  private internalController: FilePickerController | null = null;
  private segmented: VanillaSegmentedControl | null = null;
  private segmentedWrap: HTMLDivElement | null = null;
  private segmentedKindsSignature = "";
  private errorEl: HTMLParagraphElement | null = null;
  private createErrorEl: HTMLParagraphElement | null = null;
  private createRow: CreateRowHandle | null = null;
  private refreshing = false;
  private pendingRefresh = false;
  private internalNavUpdate = false;
  private lastQuery: string | null = null;
  private lastResults: PickerCandidate[] | null = null;
  private lastCanCreate: boolean | null = null;
  private destroyed = false;

  constructor(options: FilePickerSurfaceOptions) {
    this.options = { ...options };
    this.shell = createPromptShell({
      open: options.open,
      maxWidth: options.maxWidth ?? "sm:max-w-[720px]",
      onOpenChange: (open) => {
        if (!open) this.options.onClose();
      },
    });
    if (options.controller) {
      this.controller = options.controller;
    } else {
      this.internalController = new FilePickerController(
        options.source,
        options.open,
      );
      this.controller = this.internalController;
    }
    this.nav = new PromptNav({
      wrap: true,
      pageSize: options.source.pageSize ?? 7,
      onEscape: () => this.options.onClose(),
      onTab: (event) => this.handleTab(event),
      onSelect: (index, event) => this.handleNavigateSelect(index, event),
      onChange: () => {
        if (!this.internalNavUpdate) this.refresh();
      },
    });
    this.header = createPromptHeader({
      value: this.controller.query,
      placeholder: options.source.placeholder,
      isLoading: this.controller.isLoading,
      leadingIcon: options.source.leadingIcon,
      listboxId: `${options.source.idPrefix}-results`,
      expanded: false,
      activeDescendant: undefined,
      onValueChange: (value) => this.controller.setQuery(value),
      onKeyDown: (event) => this.nav.onKeyDown(event),
      onClear: () => this.controller.setQuery(""),
      onClose: () => this.options.onClose(),
    });
    this.list = createPromptList<PickerCandidate>({
      id: `${options.source.idPrefix}-results`,
      ariaLabel: "Files",
      maxHeight: 360,
      estimateSize: 46,
      getItemKey: (candidate) => candidate.id,
      createRow: (rowState) =>
        createPickerRow(rowState, {
          query: () => this.controller.query,
        }),
      onSelect: (candidate, _index, event) => {
        this.confirmCandidate(candidate, event);
      },
      onHoverIndex: (index) => this.nav.hover(index),
    });
    this.footer = createPromptFooter(options.source.footerHints);
    this.shell.panel.append(
      this.header.element,
      this.list.element,
      this.footer.element,
    );
    this.internalController?.setOnChange(() => this.refresh());
    this.refresh();
  }

  private canCreate(): boolean {
    return Boolean(
      this.options.source.canCreate && this.controller.query.trim(),
    );
  }

  private activeDescendant(): string | undefined {
    const listId = `${this.options.source.idPrefix}-results`;
    const results = this.controller.results;
    const index = this.nav.selectedIndex;
    if (index >= 0 && index < results.length) {
      return `${listId}-item-${index}`;
    }
    if (this.canCreate() && index === results.length) {
      return `${this.options.source.idPrefix}-create`;
    }
    return undefined;
  }

  private handleTab(event: PromptKeyEvent): void {
    const results = this.controller.results;
    const index = this.nav.selectedIndex;
    const candidate =
      index >= 0 && index < results.length ? (results[index] ?? null) : null;
    this.options.source.onTab?.({
      query: this.controller.query,
      candidate,
      event,
    });
  }

  private handleNavigateSelect(index: number, event: PromptKeyEvent): void {
    const results = this.controller.results;
    if (index === results.length && this.canCreate()) {
      void this.confirmCreate(event as unknown as Event);
      return;
    }
    const candidate = results[index];
    if (candidate) this.confirmCandidate(candidate, event as unknown as Event);
  }

  private confirmCandidate(candidate: PickerCandidate, event?: Event): void {
    this.options.onConfirm(candidate, event as Event);
    this.options.onClose();
  }

  private async confirmCreate(event?: Event): Promise<void> {
    (event as { preventDefault?: () => void } | undefined)?.preventDefault?.();
    if (await this.controller.create()) this.options.onClose();
  }

  private refresh(): void {
    if (this.destroyed) return;
    if (this.refreshing) {
      this.pendingRefresh = true;
      return;
    }
    this.refreshing = true;
    try {
      this.refreshOnce();
    } finally {
      this.refreshing = false;
    }
    if (this.pendingRefresh) {
      this.pendingRefresh = false;
      this.refresh();
    }
  }

  private syncSegmented(source: FilePickerSurfaceOptions["source"]): void {
    const kinds = source.kinds ?? [];
    if (kinds.length === 0) {
      if (this.segmentedWrap) {
        this.segmented?.destroy();
        this.segmented = null;
        this.segmentedWrap.remove();
        this.segmentedWrap = null;
      }
      this.segmentedKindsSignature = "";
      return;
    }
    const signature = kinds.join("\u0000");
    const value = source.kind ?? null;
    if (!this.segmented || signature !== this.segmentedKindsSignature) {
      this.segmented?.destroy();
      this.segmentedWrap?.remove();
      const wrap = document.createElement("div");
      wrap.className =
        "flex shrink-0 items-center border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)]/40 px-4 py-1.5 select-none";
      this.segmentedKindsSignature = signature;
      this.segmented = mountVanillaSegmentedControl({
        name: "file-picker-kind",
        ariaLabel: "File kind",
        value,
        className: segmentedControlRootClassName(
          "rounded-[var(--sat-radius-sm)]",
        ),
        itemClassName: segmentedControlItemClassName("sm", "capitalize"),
        indicatorClassName: segmentedControlIndicatorClassName(undefined),
        items: kinds.map((kind) => ({ value: kind, text: kind })),
        onValueChange: (next) => {
          if (next !== null) this.options.source.onKindChange?.(next);
        },
      });
      wrap.appendChild(this.segmented.element);
      this.segmentedWrap = wrap;
      this.shell.panel.insertBefore(
        wrap,
        this.errorEl ?? this.list.element,
      );
    } else {
      this.segmented.update({ value });
    }
  }

  private syncError(error: string | null): void {
    if (error) {
      if (!this.errorEl) {
        this.errorEl = document.createElement("p");
        this.errorEl.className =
          "shrink-0 px-4 py-3 sat-type-body text-[var(--sat-state-danger)]";
        this.shell.panel.insertBefore(this.errorEl, this.list.element);
      }
      this.errorEl.textContent = error;
    } else if (this.errorEl) {
      this.errorEl.remove();
      this.errorEl = null;
    }
  }

  private syncCreateError(error: string | null): void {
    if (error) {
      if (!this.createErrorEl) {
        this.createErrorEl = document.createElement("p");
        this.createErrorEl.className =
          "shrink-0 px-4 py-3 sat-type-body text-[var(--sat-state-danger)]";
        this.shell.panel.insertBefore(this.createErrorEl, this.footer.element);
      }
      this.createErrorEl.textContent = error;
    } else if (this.createErrorEl) {
      this.createErrorEl.remove();
      this.createErrorEl = null;
    }
  }

  private ensureCreateRow(): CreateRowHandle {
    if (this.createRow) return this.createRow;
    const createId = `${this.options.source.idPrefix}-create`;
    const button = mountVanillaButton({
      id: createId,
      className: CREATE_ROW_CLASS,
      attributes: {
        "data-slot": "button",
        role: "option",
        "aria-selected": false,
        tabindex: -1,
      },
      onClick: (event) => {
        (event as { preventDefault?: () => void } | undefined)?.preventDefault?.();
        void this.confirmCreate(event as Event | undefined);
      },
    });
    const handle: CreateRowHandle = {
      button,
      view: {
        key: createId,
        optionId: createId,
        element: button.element,
        update: (selected: boolean) => this.syncCreateRow(selected),
      },
    };
    this.createRow = handle;
    return handle;
  }

  private syncCreateRow(selected: boolean): void {
    if (!this.createRow) return;
    const createId = `${this.options.source.idPrefix}-create`;
    const state = this.controller;
    const isCreating = state.isCreating;
    this.createRow.button.update({
      id: createId,
      className: CREATE_ROW_CLASS,
      disabled: isCreating,
      attributes: {
        "data-slot": "button",
        role: "option",
        "aria-selected": selected,
        tabindex: -1,
        "aria-disabled": isCreating ? true : null,
      },
    });
    (this.createRow.button.element as HTMLButtonElement).disabled = isCreating;
    const icon =
      createIconSvg("file-plus", {
        size: 16,
        stroke: 1.75,
        className: "size-4 shrink-0 text-[var(--sat-text-muted)]",
      }) ?? document.createDocumentFragment();
    const text = document.createElement("span");
    text.className =
      "min-w-0 flex-1 text-left sat-type-body font-medium";
    // React split the literal prefix and the query into separate text nodes.
    text.replaceChildren(
      document.createTextNode("Create new note: "),
      document.createTextNode(state.query.trim()),
    );
    const children: Node[] = [icon, text];
    if (selected) {
      const hint = document.createElement("span");
      hint.className =
        "ml-auto shrink-0 sat-type-micro text-[var(--sat-text-muted)]";
      const key = document.createElement("span");
      key.className =
        "flex items-center rounded border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-1 py-0.5 font-mono leading-none";
      key.textContent = "\u21b5";
      hint.appendChild(key);
      children.push(hint);
    }
    this.createRow.button.element.replaceChildren(...children);
  }

  private refreshOnce(): void {
    const source = this.options.source;
    const state = this.controller;
    const results = state.results;
    const canCreate = this.canCreate();
    const query = state.query;
    const changed =
      this.lastQuery !== query ||
      this.lastResults !== results ||
      this.lastCanCreate !== canCreate;
    this.lastQuery = query;
    this.lastResults = results;
    this.lastCanCreate = canCreate;
    const totalRows = results.length + (canCreate ? 1 : 0);
    this.internalNavUpdate = true;
    try {
      this.nav.setTotal(totalRows);
      if (changed) this.nav.reset();
    } finally {
      this.internalNavUpdate = false;
    }
    const selectedIndex = this.nav.selectedIndex;
    const activeDescendant = this.activeDescendant();
    this.header.update({
      value: query,
      placeholder: source.placeholder,
      isLoading: state.isLoading,
      leadingIcon: source.leadingIcon,
      listboxId: `${source.idPrefix}-results`,
      expanded: totalRows > 0,
      activeDescendant,
    });
    this.syncSegmented(source);
    this.syncError(state.error);
    let createView: PromptExtraRowView | null = null;
    if (canCreate) {
      const handle = this.ensureCreateRow();
      this.syncCreateRow(selectedIndex === results.length);
      createView = handle.view;
    }
    this.list.update({
      items: results,
      selectedIndex,
      scrollRequest: this.nav.scrollRequest,
      extras: createView ? [createView] : [],
      emptyText: state.query ? source.emptyLabel : "No files found",
      reflowEnabled: state.query.trim().length > 0,
      version: state.query,
    });
    if (!canCreate && this.createRow) {
      this.createRow.button.destroy();
      this.createRow = null;
    }
    this.syncCreateError(state.createError);
    this.footer.setHints(source.footerHints);
  }

  update(next: Partial<FilePickerSurfaceOptions>): void {
    const previous = this.options;
    this.options = { ...this.options, ...next };
    if (next.open !== undefined && next.open !== previous.open) {
      this.shell.setOpen(next.open);
      this.internalController?.setOpen(next.open);
    }
    if ("source" in next && next.source) {
      if (this.internalController && next.source !== previous.source) {
        this.internalController.updateSource(next.source);
      }
      this.nav.setCallbacks({
        onEscape: () => this.options.onClose(),
        onTab: (event) => this.handleTab(event),
        onSelect: (index, event) => this.handleNavigateSelect(index, event),
        onChange: () => {
          if (!this.internalNavUpdate) this.refresh();
        },
      });
    }
    if ("controller" in next) {
      this.applyController(next.controller);
    }
    this.refresh();
  }

  private applyController(controller: PickerControllerState | undefined): void {
    if (controller) {
      if (controller === this.controller) return;
      this.internalController?.setOnChange(undefined);
      this.internalController = null;
      this.controller = controller;
      return;
    }
    if (this.internalController) return;
    const source = this.options.source;
    const internal = new FilePickerController(
      source,
      this.options.open ?? true,
      () => this.refresh(),
    );
    this.internalController = internal;
    this.controller = internal;
  }

  setOpen(open: boolean): void {
    this.update({ open });
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.internalController?.setOnChange(undefined);
    this.list.destroy();
    this.createRow?.button.destroy();
    this.createRow = null;
    this.segmented?.destroy();
    this.segmented = null;
    this.header.destroy();
    this.footer.destroy();
    this.shell.destroy();
  }
}

export function createFilePickerSurface(
  options: FilePickerSurfaceOptions,
): FilePickerSurface {
  return new FilePickerSurface(options);
}
