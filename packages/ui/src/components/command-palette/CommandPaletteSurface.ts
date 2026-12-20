import type { IconDescriptor } from "../icons";
import { createCommandRow } from "./commandRowDom";
import type { CommandItemProps } from "./types";
import { createPromptFooter, type PromptFooterHint } from "../prompt/PromptFooter";
import { createPromptHeader, type PromptHeader } from "../prompt/PromptHeader";
import { createPromptList, type PromptList } from "../prompt/PromptList";
import { createPromptShell, type PromptShell } from "../prompt/PromptShell";
import { createGlyphSvg } from "../prompt/glyphDom";
import type { PromptScrollRequest } from "../prompt/PromptNav";

const LIST_ID = "command-palette-results";
const DEFAULT_PLACEHOLDER = "Type a command...";
const DEFAULT_EMPTY_TEXT = "No commands found.";

export interface CommandPaletteSurfaceOptions {
  open: boolean;
  query: string;
  items: readonly CommandItemProps[];
  selectedIndex: number;
  scrollRequest?: PromptScrollRequest | null;
  placeholder?: string;
  emptyText?: string;
  isLoading?: boolean;
  leadingIcon?: IconDescriptor;
  onOpenChange?: (open: boolean) => void;
  onQueryChange?: (query: string) => void;
  onSelect?: (item: CommandItemProps) => void;
  onTogglePin?: (item: CommandItemProps) => void;
  onHoverIndex?: (index: number) => void;
  onKeyDown?: (event: KeyboardEvent) => void;
}

function commandFooterHints(): PromptFooterHint[] {
  const arrows = document.createElement("span");
  arrows.className = "flex items-center gap-0.5";
  arrows.appendChild(createGlyphSvg("arrow-up", { size: 10 }));
  arrows.appendChild(createGlyphSvg("arrow-down", { size: 10 }));
  const enter = createGlyphSvg("corner-down-left", { size: 10 });
  const esc = document.createElement("span");
  esc.className = "px-1.5 py-0.5 rounded sat-type-micro uppercase";
  esc.textContent = "esc";
  return [
    { icon: { kind: "node", node: arrows }, label: "to navigate" },
    { icon: { kind: "node", node: enter }, label: "to use" },
    { icon: { kind: "node", node: esc }, label: "to dismiss" },
  ];
}

export class CommandPaletteSurface {
  private readonly shell: PromptShell;
  private readonly header: PromptHeader;
  private readonly list: PromptList<CommandItemProps>;
  private readonly footer: ReturnType<typeof createPromptFooter>;
  private options: CommandPaletteSurfaceOptions;

  constructor(options: CommandPaletteSurfaceOptions) {
    this.options = { ...options };
    this.shell = createPromptShell({
      open: options.open,
      onOpenChange: (open) => this.options.onOpenChange?.(open),
    });
    this.header = createPromptHeader({
      value: options.query,
      placeholder: options.placeholder ?? DEFAULT_PLACEHOLDER,
      leadingIcon: options.leadingIcon,
      isLoading: options.isLoading ?? false,
      listboxId: LIST_ID,
      expanded: options.open,
      activeDescendant: this.activeDescendant(),
      onValueChange: (value) => this.options.onQueryChange?.(value),
      onKeyDown: (event) => this.options.onKeyDown?.(event),
      onClear: () => {
        this.options.onQueryChange?.("");
        this.header.focus();
      },
      onClose: () => this.options.onOpenChange?.(false),
    });
    this.list = createPromptList<CommandItemProps>({
      id: LIST_ID,
      ariaLabel: "Commands",
      maxHeight: 450,
      getItemKey: (item) => item.id,
      createRow: (state) =>
        createCommandRow(state, {
          onSelect: (event) => state.select(event),
          onTogglePin: this.options.onTogglePin
            ? (item) => {
                this.options.onTogglePin?.(item);
                this.header.focus();
              }
            : undefined,
        }),
      onSelect: (item) => {
        this.options.onSelect?.(item);
      },
      onHoverIndex: (index) => {
        this.options.onHoverIndex?.(index);
      },
    });
    this.footer = createPromptFooter(commandFooterHints());
    this.shell.panel.append(
      this.header.element,
      this.list.element,
      this.footer.element,
    );
    this.refresh();
  }

  private activeDescendant(): string | undefined {
    return this.options.items[this.options.selectedIndex]
      ? `${LIST_ID}-item-${this.options.selectedIndex}`
      : undefined;
  }

  private refresh(): void {
    const o = this.options;
    this.header.update({
      value: o.query,
      placeholder: o.placeholder ?? DEFAULT_PLACEHOLDER,
      leadingIcon: o.leadingIcon,
      isLoading: o.isLoading ?? false,
      expanded: o.open,
      activeDescendant: this.activeDescendant(),
    });
    this.list.update({
      items: o.items,
      selectedIndex: o.selectedIndex,
      scrollRequest: o.scrollRequest ?? null,
      emptyText: o.emptyText ?? DEFAULT_EMPTY_TEXT,
      reflowEnabled: true,
    });
  }

  update(next: Partial<CommandPaletteSurfaceOptions>): void {
    const previousOpen = this.options.open;
    this.options = { ...this.options, ...next };
    if (next.open !== undefined && next.open !== previousOpen) {
      this.shell.setOpen(next.open);
    }
    this.refresh();
  }

  setOpen(open: boolean): void {
    this.update({ open });
  }

  focusInput(): void {
    this.header.focus();
  }

  destroy(): void {
    this.header.destroy();
    this.list.destroy();
    this.footer.destroy();
    this.shell.destroy();
  }
}

export function createCommandPaletteSurface(
  options: CommandPaletteSurfaceOptions,
): CommandPaletteSurface {
  return new CommandPaletteSurface(options);
}
