import { createPromptFooter, type PromptFooter } from "./PromptFooter";
import {
  createPromptHeader,
  type PromptHeader,
} from "./PromptHeader";
import {
  createPromptList,
  type PromptList,
} from "./PromptList";
import type { PromptScrollRequest } from "./PromptNav";
import { createPromptShell, type PromptShell } from "./PromptShell";
import { createTemplateRow } from "./templateRowDom";

export interface TemplatePickerSurfaceOptions {
  open: boolean;
  query: string;
  items: readonly string[];
  isLoading: boolean;
  error: string | null;
  selectedIndex: number;
  scrollRequest?: PromptScrollRequest | null;
  placeholder?: string;
  onOpenChange?: (open: boolean) => void;
  onQueryChange?: (query: string) => void;
  onKeyDown?: (event: KeyboardEvent) => void;
  onHoverIndex?: (index: number) => void;
  onSelect?: (name: string) => void;
}

const LIST_ID = "template-picker-results";
const DEFAULT_PLACEHOLDER = "Insert template\u2026";
const EMPTY_TEXT =
  "No templates yet \u2014 add Markdown files to your template folder";

export class TemplatePickerSurface {
  private readonly shell: PromptShell;
  private readonly header: PromptHeader;
  private readonly footer: PromptFooter;
  private list: PromptList<string> | null = null;
  private fallbackEl: HTMLDivElement | null = null;
  private fallbackSignature = "";
  private options: TemplatePickerSurfaceOptions;

  constructor(options: TemplatePickerSurfaceOptions) {
    this.options = { ...options };
    this.shell = createPromptShell({
      open: options.open,
      maxWidth: "sm:max-w-[600px]",
      onOpenChange: (open) => {
        if (!open) this.options.onOpenChange?.(false);
      },
    });
    this.header = createPromptHeader({
      value: options.query,
      placeholder: options.placeholder ?? DEFAULT_PLACEHOLDER,
      isLoading: options.isLoading,
      listboxId: LIST_ID,
      expanded: options.items.length > 0,
      activeDescendant: this.activeDescendant(),
      onValueChange: (value) => this.options.onQueryChange?.(value),
      onKeyDown: (event) => this.options.onKeyDown?.(event),
    });
    this.footer = createPromptFooter();
    this.shell.panel.append(this.header.element, this.footer.element);
    this.refresh();
  }

  private activeDescendant(): string | undefined {
    return this.options.items[this.options.selectedIndex] !== undefined
      ? `${LIST_ID}-item-${this.options.selectedIndex}`
      : undefined;
  }

  private refreshFallback(): void {
    const { error, isLoading } = this.options;
    const signature = `${error ?? ""}\u0000${isLoading ? 1 : 0}`;
    if (signature === this.fallbackSignature && this.fallbackEl) return;
    this.fallbackSignature = signature;
    if (!this.fallbackEl) {
      this.fallbackEl = document.createElement("div");
      this.fallbackEl.id = LIST_ID;
      this.fallbackEl.setAttribute("role", "listbox");
      this.fallbackEl.setAttribute("aria-label", "Templates");
      this.fallbackEl.className = "max-h-[320px] overflow-y-auto px-2";
      this.shell.panel.insertBefore(this.fallbackEl, this.footer.element);
    }
    if (error) {
      const p = document.createElement("p");
      p.className =
        "px-4 py-3 sat-type-body text-[var(--sat-state-danger)]";
      p.textContent = error;
      this.fallbackEl.replaceChildren(p);
    } else if (!isLoading) {
      const p = document.createElement("p");
      p.className =
        "px-4 py-3 sat-type-body text-[var(--sat-text-muted)]";
      p.textContent = EMPTY_TEXT;
      this.fallbackEl.replaceChildren(p);
    } else {
      this.fallbackEl.replaceChildren();
    }
  }

  private refreshList(): void {
    const o = this.options;
    if (!this.list) {
      this.list = createPromptList<string>({
        id: LIST_ID,
        ariaLabel: "Templates",
        maxHeight: 320,
        getItemKey: (name) => name,
        createRow: (state) =>
          createTemplateRow(state, { query: () => this.options.query }),
        onSelect: (name) => this.options.onSelect?.(name),
        onHoverIndex: (index) => this.options.onHoverIndex?.(index),
      });
      this.shell.panel.insertBefore(this.list.element, this.footer.element);
    }
    this.list.update({
      items: o.items,
      selectedIndex: o.selectedIndex,
      scrollRequest: o.scrollRequest ?? null,
      reflowEnabled: true,
      version: o.query,
    });
  }

  private refresh(): void {
    const o = this.options;
    this.header.update({
      value: o.query,
      placeholder: o.placeholder ?? DEFAULT_PLACEHOLDER,
      isLoading: o.isLoading,
      expanded: o.items.length > 0,
      activeDescendant: this.activeDescendant(),
    });
    const showList = !o.error && !o.isLoading && o.items.length > 0;
    if (showList) {
      if (this.fallbackEl) {
        this.fallbackEl.remove();
        this.fallbackEl = null;
        this.fallbackSignature = "";
      }
      this.refreshList();
    } else {
      if (this.list) {
        this.list.destroy();
        this.list = null;
      }
      this.refreshFallback();
    }
  }

  update(next: Partial<TemplatePickerSurfaceOptions>): void {
    const previousOpen = this.options.open;
    this.options = { ...this.options, ...next };
    if (next.open !== undefined && next.open !== previousOpen) {
      this.shell.setOpen(next.open);
    }
    this.refresh();
  }

  destroy(): void {
    this.list?.destroy();
    this.list = null;
    this.fallbackEl?.remove();
    this.fallbackEl = null;
    this.header.destroy();
    this.footer.destroy();
    this.shell.destroy();
  }
}

export function createTemplatePickerSurface(
  options: TemplatePickerSurfaceOptions,
): TemplatePickerSurface {
  return new TemplatePickerSurface(options);
}
