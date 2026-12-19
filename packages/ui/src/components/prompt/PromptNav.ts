/**
 * Framework-free prompt selection and keyboard state machine. Owns wrapping
 * arrows, Home/End, paging, Ctrl+P/N, Enter/Escape/Tab routing, IME guards,
 * hover-without-scroll and keyboard scroll requests.
 */

export interface PromptKeyEvent {
  key: string;
  preventDefault(): void;
  isComposing?: boolean;
  keyCode?: number;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  nativeEvent?: { isComposing?: boolean; keyCode?: number };
}

export interface PromptScrollRequest {
  index: number;
  token: number;
}

export interface PromptNavOptions {
  wrap?: boolean;
  pageSize?: number;
  onEscape?: () => void;
  onTab?: (event: PromptKeyEvent) => void;
  onSelect?: (index: number, event: PromptKeyEvent) => void;
  onChange?: () => void;
}

export type PromptSelectionSource = "keyboard" | "pointer" | "programmatic";

export function isComposingKey(event: PromptKeyEvent): boolean {
  return (
    event.isComposing === true ||
    event.keyCode === 229 ||
    event.nativeEvent?.isComposing === true ||
    event.nativeEvent?.keyCode === 229
  );
}

function clampIndex(index: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(Math.max(index, 0), total - 1);
}

export class PromptNav {
  private readonly wrap: boolean;
  private readonly pageSize: number;
  private onEscape: (() => void) | undefined;
  private onTab: ((event: PromptKeyEvent) => void) | undefined;
  private onSelect: ((index: number, event: PromptKeyEvent) => void) | undefined;
  private onChange: (() => void) | undefined;
  private total = 0;
  private rawIndex = 0;
  private token = 0;
  private request: PromptScrollRequest | null = null;

  constructor(options: PromptNavOptions = {}) {
    this.wrap = options.wrap ?? true;
    this.pageSize = options.pageSize ?? 10;
    this.onEscape = options.onEscape;
    this.onTab = options.onTab;
    this.onSelect = options.onSelect;
    this.onChange = options.onChange;
  }

  get selectedIndex(): number {
    return clampIndex(this.rawIndex, this.total);
  }

  get scrollRequest(): PromptScrollRequest | null {
    return this.request;
  }

  setCallbacks(
    callbacks: Pick<PromptNavOptions, "onEscape" | "onTab" | "onSelect" | "onChange">,
  ): void {
    this.onEscape = callbacks.onEscape;
    this.onTab = callbacks.onTab;
    this.onSelect = callbacks.onSelect;
    this.onChange = callbacks.onChange;
  }

  setTotal(total: number): void {
    const nextTotal = Math.max(0, total);
    if (nextTotal === this.total) return;
    this.total = nextTotal;
    const clamped = this.selectedIndex;
    if (clamped !== this.rawIndex) {
      this.rawIndex = clamped;
      this.emit();
    }
  }

  private emit(): void {
    this.onChange?.();
  }

  private commit(index: number, source: PromptSelectionSource): void {
    if (this.total === 0) return;
    const next = clampIndex(index, this.total);
    const selected = this.selectedIndex;
    if (next !== selected) {
      this.rawIndex = next;
    }
    if (source === "keyboard") {
      this.token += 1;
      this.request = { index: next, token: this.token };
    }
    if (next !== selected || source === "keyboard") this.emit();
  }

  setSelectedIndex(
    index: number,
    source: PromptSelectionSource = "programmatic",
  ): void {
    this.commit(index, source);
  }

  hover(index: number): void {
    this.commit(index, "pointer");
  }

  reset(): void {
    this.rawIndex = 0;
    this.request = null;
    this.emit();
  }

  requestScroll(index?: number): void {
    if (this.total === 0) return;
    this.token += 1;
    this.request = {
      index: clampIndex(index ?? this.selectedIndex, this.total),
      token: this.token,
    };
    this.emit();
  }

  private step(delta: number, allowWrap: boolean): number {
    if (this.total === 0) return 0;
    const next = this.selectedIndex + delta;
    if (allowWrap) return ((next % this.total) + this.total) % this.total;
    return clampIndex(next, this.total);
  }

  selectNext(): void {
    if (this.total === 0) return;
    this.commit(this.step(1, this.wrap), "keyboard");
  }

  selectPrev(): void {
    if (this.total === 0) return;
    this.commit(this.step(-1, this.wrap), "keyboard");
  }

  onKeyDown(event: PromptKeyEvent): void {
    const key = event.key;
    const composing = isComposingKey(event);

    if (key === "Escape") {
      if (composing) return;
      event.preventDefault();
      this.onEscape?.();
      return;
    }

    if (key === "Tab") {
      if (composing) return;
      event.preventDefault();
      this.onTab?.(event);
      return;
    }

    if (key === "Enter") {
      if (composing) return;
      event.preventDefault();
      if (this.total === 0) return;
      this.onSelect?.(this.selectedIndex, event);
      return;
    }

    if (
      key === "ArrowDown" ||
      key === "ArrowUp" ||
      key === "PageDown" ||
      key === "PageUp"
    ) {
      if (composing) return;
      event.preventDefault();
      if (this.total === 0) return;
      const size = Math.max(1, this.pageSize);
      if (key === "ArrowDown") this.commit(this.step(1, this.wrap), "keyboard");
      else if (key === "ArrowUp") this.commit(this.step(-1, this.wrap), "keyboard");
      else if (key === "PageDown") this.commit(this.step(size, false), "keyboard");
      else this.commit(this.step(-size, false), "keyboard");
      return;
    }

    if (key === "Home" || key === "End") {
      event.preventDefault();
      if (this.total === 0) return;
      this.commit(key === "Home" ? 0 : this.total - 1, "keyboard");
      return;
    }

    if (
      (key === "p" || key === "P" || key === "n" || key === "N") &&
      event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      event.preventDefault();
      if (this.total === 0) return;
      const down = key === "n" || key === "N";
      this.commit(this.step(down ? 1 : -1, this.wrap), "keyboard");
    }
  }
}
