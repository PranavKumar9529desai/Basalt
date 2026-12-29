import { createIconSvg, type IconName } from "../icons";
import { createInputClearButtonElement } from "../ui/input-clear-button";
import {
  mountVanillaInput,
  type VanillaAttributes,
  type VanillaInputOptions,
} from "../ui/vanilla-primitive";
import { deriveSearchLabel } from "../../lib/search-label";
import { cn } from "../../lib/utils";

export const commandInputClassName =
  "bg-transparent dark:bg-transparent flex-1 w-full sat-type-title h-10 rounded-none border-0 border-none outline-hidden focus:ring-0 focus:outline-hidden focus-visible:ring-0 focus-visible:border-transparent shadow-none disabled:cursor-not-allowed disabled:opacity-50 placeholder:text-[var(--sat-text-muted)]";

const INPUT_BASE_CLASS =
  "border-[var(--sat-layout-border)] aria-invalid:ring-[var(--sat-state-danger)]/20 aria-invalid:border-[var(--sat-state-danger)] disabled:bg-[var(--sat-surface-3)]/50 h-[30px] rounded-[5px] border bg-transparent px-2 py-1 sat-type-default text-[var(--sat-text-primary)] transition-colors file:h-6 file:font-medium aria-invalid:ring-3 file:text-[var(--sat-text-primary)] placeholder:text-[var(--sat-text-muted)] w-full min-w-0 outline-hidden file:inline-flex file:border-0 file:bg-transparent disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50";

const SPINNER_CLASS =
  "inline-block shrink-0 animate-spin rounded-full border-2 h-3 w-3 border-muted-foreground border-t-primary";

export interface PromptHeaderInputProps {
  [key: string]: unknown;
}

export interface PromptHeaderOptions {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  onInput?: (event: Event) => void;
  onKeyDown?: (event: KeyboardEvent) => void;
  placeholder?: string;
  ariaLabel?: string;
  isLoading?: boolean;
  inputProps?: PromptHeaderInputProps;
  listboxId?: string;
  expanded?: boolean;
  activeDescendant?: string;
  leadingIcon?: IconName;
  trailing?: IconName;
  trailingElement?: HTMLElement | null;
  hasValue?: boolean;
  onClear?: () => void;
  onClose?: () => void;
}

function toAttributeValue(value: unknown): string | number | boolean | null {
  if (
    value === null ||
    value === undefined ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return value as string | number | boolean | null;
  }
  return null;
}

function renderHeaderIcon(name: IconName | undefined): Node {
  return createIconSvg(name) ?? document.createDocumentFragment();
}

export class PromptHeader {
  readonly element: HTMLDivElement;
  readonly inputElement: HTMLInputElement;
  private options: PromptHeaderOptions;
  private readonly input: ReturnType<typeof mountVanillaInput>;
  private leadingWrap: HTMLSpanElement | null = null;
  private trailingWrap: HTMLSpanElement | null = null;
  private trailingElement: HTMLElement | null = null;
  private spinner: HTMLSpanElement | null = null;
  private clearButton: HTMLButtonElement | null = null;
  private leadingSource: IconName | undefined = undefined;
  private trailingSource: IconName | undefined = undefined;
  private attrKeys = new Set<string>();
  private attrSignature = "";
  private controlled: boolean;

  constructor(options: PromptHeaderOptions = {}) {
    this.options = { ...options };
    this.controlled = options.value !== undefined;
    this.element = document.createElement("div");

    if (options.leadingIcon !== undefined && options.leadingIcon !== null) {
      this.leadingWrap = document.createElement("span");
      this.leadingWrap.className =
        "flex shrink-0 items-center pl-4 text-[var(--sat-text-muted)]";
      this.leadingSource = options.leadingIcon;
      this.leadingWrap.appendChild(renderHeaderIcon(options.leadingIcon));
      this.element.appendChild(this.leadingWrap);
    }

    const initialValue = options.value ?? options.defaultValue;
    const initialAttributes = this.buildAttributes();
    this.attrSignature = JSON.stringify(initialAttributes);
    const inputOptions: VanillaInputOptions = {
      className: this.inputClassName(),
      value: initialValue,
      attributes: initialAttributes,
      onValueChange: (next) => {
        this.options = { ...this.options, value: next };
        this.input.update({ value: next });
        this.options.onValueChange?.(next);
        this.refreshClear(next.length > 0);
      },
    };
    this.input = mountVanillaInput(inputOptions);
    this.inputElement = this.input.element as HTMLInputElement;
    this.element.appendChild(this.inputElement);
    this.inputElement.addEventListener("input", (event) => {
      this.options.onInput?.(event);
      this.refreshClear();
    });
    this.inputElement.addEventListener("keydown", (event) => {
      this.options.onKeyDown?.(event);
    });

    if (options.trailing !== undefined && options.trailing !== null) {
      this.trailingWrap = document.createElement("span");
      this.trailingWrap.className = "contents";
      this.trailingSource = options.trailing;
      this.trailingWrap.appendChild(renderHeaderIcon(options.trailing));
      this.element.appendChild(this.trailingWrap);
    }

    if (options.trailingElement) {
      this.setTrailingElement(options.trailingElement);
    }

    if (options.isLoading) this.setLoading(true);
    this.refreshClear();
  }

  private inputClassName(): string {
    const base = cn(
      commandInputClassName,
      this.options.leadingIcon ? "px-3" : "px-4",
    );
    return cn(INPUT_BASE_CLASS, base);
  }

  private buildAttributes(): VanillaAttributes {
    const inputProps = (this.options.inputProps ?? {}) as Record<string, unknown>;
    const placeholder =
      (inputProps.placeholder as string | undefined) ??
      this.options.placeholder ??
      "Search\u2026";
    const labelledBy = inputProps["aria-labelledby"];
    const resolvedLabel = labelledBy
      ? undefined
      : ((inputProps["aria-label"] as string | undefined) ??
        this.options.ariaLabel ??
        deriveSearchLabel(
          (inputProps.placeholder as string | undefined) ?? this.options.placeholder,
        ));
    const combobox: VanillaAttributes = this.options.listboxId
      ? {
          role: "combobox",
          "aria-expanded": this.options.expanded ?? false,
          "aria-controls": this.options.listboxId,
          "aria-activedescendant": this.options.activeDescendant ?? null,
          "aria-autocomplete": "list",
        }
      : {};
    const merged: Record<string, unknown> = {
      ...combobox,
      ...inputProps,
      placeholder,
      "aria-label": resolvedLabel ?? null,
    };
    const attributes: VanillaAttributes = {};
    for (const key of this.attrKeys) {
      if (!(key in merged)) merged[key] = null;
    }
    for (const [key, raw] of Object.entries(merged)) {
      if (
        key === "className" ||
        key === "value" ||
        key === "defaultValue" ||
        key === "onInput" ||
        key === "onChange" ||
        key === "onKeyDown" ||
        typeof raw === "function"
      ) {
        continue;
      }
      attributes[key] = toAttributeValue(raw);
    }
    this.attrKeys = new Set(Object.keys(attributes));
    return attributes;
  }

  private syncAttributes(): void {
    const attributes = this.buildAttributes();
    const signature = JSON.stringify(attributes);
    if (signature === this.attrSignature) return;
    this.attrSignature = signature;
    this.input.setAttributes(attributes);
  }

  private currentInputText(): string {
    return this.inputElement.value;
  }

  private hasText(): boolean {
    return this.options.hasValue ?? this.currentInputText().length > 0;
  }

  private refreshClear(hasTextOverride?: boolean): void {
    const hasText = hasTextOverride ?? this.hasText();
    const showClear = hasText
      ? this.options.onClear !== undefined
      : this.options.onClose !== undefined;
    this.element.className = cn(
      "relative flex shrink-0 items-center w-full",
      showClear ? "pr-12" : "pr-4",
    );
    if (showClear) {
      if (!this.clearButton) {
        this.clearButton = createInputClearButtonElement({
          label: hasText ? "Clear search" : "Close",
          size: "md",
          className: "right-4",
          onClick: () => {
            if (this.hasText()) this.options.onClear?.();
            else this.options.onClose?.();
          },
        });
        this.element.insertBefore(this.clearButton, this.spinner);
      }
      this.clearButton.setAttribute(
        "aria-label",
        hasText ? "Clear search" : "Close",
      );
    } else if (this.clearButton) {
      this.clearButton.remove();
      this.clearButton = null;
    }
  }

  private setLoading(isLoading: boolean): void {
    if (isLoading && !this.spinner) {
      this.spinner = document.createElement("span");
      this.spinner.setAttribute("aria-hidden", "true");
      this.spinner.className = SPINNER_CLASS;
      this.element.insertBefore(this.spinner, this.clearButton);
    } else if (!isLoading && this.spinner) {
      this.spinner.remove();
      this.spinner = null;
    }
  }

  private setLeading(icon: IconName | undefined): void {
    if (icon === this.leadingSource) return;
    this.leadingSource = icon;
    if (icon === undefined || icon === null) {
      this.leadingWrap?.remove();
      this.leadingWrap = null;
      this.input.update({ className: this.inputClassName() });
      return;
    }
    let wrap = this.leadingWrap;
    if (!wrap) {
      wrap = document.createElement("span");
      wrap.className =
        "flex shrink-0 items-center pl-4 text-[var(--sat-text-muted)]";
      this.leadingWrap = wrap;
      this.element.insertBefore(wrap, this.inputElement);
    }
    wrap.replaceChildren(renderHeaderIcon(icon));
    this.input.update({ className: this.inputClassName() });
  }

  private setTrailing(node: IconName | undefined): void {
    if (node === this.trailingSource) return;
    this.trailingSource = node;
    if (node === undefined || node === null) {
      this.trailingWrap?.remove();
      this.trailingWrap = null;
      return;
    }
    let wrap = this.trailingWrap;
    if (!wrap) {
      wrap = document.createElement("span");
      wrap.className = "contents";
      this.trailingWrap = wrap;
      this.element.insertBefore(wrap, this.clearButton ?? this.spinner);
    }
    wrap.replaceChildren(renderHeaderIcon(node));
  }

  private setTrailingElement(node: HTMLElement | null | undefined): void {
    const next = node ?? null;
    if (next === this.trailingElement) return;
    this.trailingElement?.remove();
    this.trailingElement = next;
    if (!next) return;
    this.element.insertBefore(next, this.clearButton ?? this.spinner);
  }

  setQuery(value: string): void {
    this.options = { ...this.options, value };
    this.controlled = true;
    if (this.inputElement.value !== value) {
      this.input.update({ value });
    } else if (((this.input.instance.get() as { value?: string }).value ?? "") !== value) {
      this.input.update({ value });
    }
    this.refreshClear();
  }

  focus(options?: FocusOptions): void {
    this.inputElement.focus(options ?? { preventScroll: true });
  }

  update(next: Partial<PromptHeaderOptions>): void {
    const previous = this.options;
    this.options = { ...this.options, ...next };
    if (next.value !== undefined) this.controlled = true;
    if ("leadingIcon" in next) this.setLeading(next.leadingIcon);
    if ("trailing" in next) this.setTrailing(next.trailing);
    if ("trailingElement" in next) this.setTrailingElement(next.trailingElement);
    if ("isLoading" in next) this.setLoading(Boolean(this.options.isLoading));
    if (this.controlled) {
      if (next.value !== undefined && next.value !== previous.value) {
        this.setQuery(next.value);
      } else if (this.inputElement.value !== this.options.value) {
        this.setQuery(this.options.value ?? "");
      }
    }
    this.syncAttributes();
    this.refreshClear();
  }

  destroy(): void {
    this.input.destroy();
    this.trailingElement = null;
    this.clearButton = null;
    this.spinner = null;
    this.element.remove();
  }
}

export function createPromptHeader(options: PromptHeaderOptions = {}): PromptHeader {
  return new PromptHeader(options);
}
