import {
  fuzzyMatch,
  getPinnedCommands,
  recordRecentCommand,
  subscribePinnedCommands,
  togglePinnedCommand,
  type CommandPaletteOption,
  type CommandPaletteStep,
  type CommandService,
} from "@workspace/commands";
import { formatHotkey, type KeybindingService } from "@workspace/keybindings";
import {
  createCommandPaletteSurface as createPaletteSurface,
  type CommandItemProps,
  type CommandPaletteSurface,
} from "@workspace/ui/components/command-palette";
import {
  PromptNav,
  isComposingKey,
  type PromptKeyEvent,
} from "@workspace/ui/components/prompt";

import type { CommandPaletteStore } from "../store/commandPaletteStore";

interface ActiveStep {
  commandId: string;
  step: CommandPaletteStep;
}

interface LoadedStep {
  activeStep: ActiveStep | null;
  items: CommandPaletteOption[];
  error?: string;
  isLoading: boolean;
}

export interface CommandPaletteControllerDeps {
  keybindingService: KeybindingService;
  store: CommandPaletteStore;
}

export class CommandPaletteController {
  private readonly keybindingService: KeybindingService;
  private readonly store: CommandPaletteStore;
  private readonly commandService: CommandService;
  private readonly nav: PromptNav;
  private readonly surface: CommandPaletteSurface;
  private readonly unsubscribeStore: () => void;
  private readonly unsubscribePinned: () => void;
  private stepStack: ActiveStep[] = [];
  private loaded: LoadedStep = { activeStep: null, items: [], isLoading: false };
  private query = "";
  private items: CommandItemProps[] = [];
  private isOpen = false;
  private initialStepId: string | null = null;
  private stepLoadToken = 0;
  private syncingNav = false;
  private refreshing = false;
  private pendingRefresh = false;
  private scope: ReturnType<KeybindingService["pushScope"]> | null = null;
  private scopeOff: (() => void) | null = null;

  constructor(deps: CommandPaletteControllerDeps) {
    this.keybindingService = deps.keybindingService;
    this.store = deps.store;
    this.commandService = deps.keybindingService.getCommandService();
    this.nav = new PromptNav({
      wrap: true,
      pageSize: 10,
      onEscape: () => this.onBack(),
      onSelect: (index) => {
        const item = this.items[index];
        if (item) void this.selectItem(item);
      },
      onChange: () => {
        if (!this.syncingNav) this.refreshSurface();
      },
    });
    const storeState = this.store.getState();
    this.surface = createPaletteSurface({
      open: storeState.open,
      query: this.query,
      items: this.items,
      selectedIndex: 0,
      scrollRequest: null,
      placeholder: undefined,
      emptyText: undefined,
      isLoading: false,
      onOpenChange: (open) => {
        const store = this.store.getState();
        if (open) store.openPalette();
        else store.closePalette();
      },
      onQueryChange: (value) => this.setQuery(value),
      onSelect: (item) => {
        void this.selectItem(item);
      },
      onTogglePin: (item) => {
        togglePinnedCommand(item.id);
      },
      onHoverIndex: (index) => this.nav.hover(index),
      onKeyDown: (event) => this.handleKeyDown(event),
    });
    this.syncFromStore();
    this.unsubscribeStore = this.store.subscribe(() =>
      this.onStoreChange(),
    );
    this.unsubscribePinned = subscribePinnedCommands(() => {
      if (!this.isOpen) return;
      this.recomputeItems();
      this.refreshSurface();
    });
  }

  private current(): ActiveStep | undefined {
    return this.stepStack[this.stepStack.length - 1];
  }

  private registerScope(): void {
    if (this.scope) return;
    const scope = this.keybindingService.pushScope(
      undefined,
      "CommandPalette",
      true,
    );
    const off = scope.register("Escape", (event) => {
      const keyEvent = event as KeyboardEvent & { which?: number };
      if (
        keyEvent.isComposing ||
        keyEvent.keyCode === 229 ||
        keyEvent.which === 229
      ) {
        return false;
      }
      this.onBack();
      return true;
    });
    this.scope = scope;
    this.scopeOff = off;
  }

  private unregisterScope(): void {
    this.scopeOff?.();
    this.scopeOff = null;
    if (this.scope) {
      this.keybindingService.popScope(this.scope);
      this.scope = null;
    }
  }

  private onStoreChange(): void {
    const previousOpen = this.isOpen;
    const previousInitial = this.initialStepId;
    const state = this.store.getState();
    if (!state.open) {
      if (previousOpen) {
        this.isOpen = false;
        this.initialStepId = null;
        this.stepLoadToken += 1;
        this.stepStack = [];
        this.loaded = { activeStep: null, items: [], isLoading: false };
        this.query = "";
        this.syncingNav = true;
        try {
          this.nav.setTotal(0);
          this.nav.reset();
        } finally {
          this.syncingNav = false;
        }
        this.unregisterScope();
        this.recomputeItems();
        this.refreshSurface();
      }
      return;
    }
    this.isOpen = true;
    this.initialStepId = state.initialStepId;
    if (!previousOpen) {
      this.registerScope();
      this.syncingNav = true;
      try {
        this.nav.reset();
      } finally {
        this.syncingNav = false;
      }
    }
    const initialChanged =
      !previousOpen || state.initialStepId !== previousInitial;
    if (initialChanged && state.initialStepId) {
      const step = this.commandService.getPaletteStep(state.initialStepId);
      if (step) {
        this.stepStack = [{ step, commandId: state.initialStepId }];
        this.query = "";
        this.syncingNav = true;
        try {
          this.nav.reset();
        } finally {
          this.syncingNav = false;
        }
        this.recomputeItems();
        this.refreshSurface();
        this.loadCurrentStep();
        return;
      }
    }
    this.recomputeItems();
    this.refreshSurface();
    if (initialChanged) {
      const current = this.current();
      if (current) this.loadCurrentStep();
    }
  }

  private syncFromStore(): void {
    const state = this.store.getState();
    this.isOpen = state.open;
    this.initialStepId = state.initialStepId;
    if (!this.isOpen) {
      this.recomputeItems();
      this.refreshSurface();
      return;
    }
    this.registerScope();
    if (state.initialStepId) {
      const step = this.commandService.getPaletteStep(state.initialStepId);
      if (step) {
        this.stepStack = [{ step, commandId: state.initialStepId }];
      }
    }
    this.recomputeItems();
    this.refreshSurface();
    if (this.current()) this.loadCurrentStep();
  }

  private loadCurrentStep(): void {
    const current = this.current();
    if (!this.isOpen || !current) return;
    const token = ++this.stepLoadToken;
    this.loaded = { activeStep: current, items: [], isLoading: true };
    this.refreshSurface();
    void Promise.resolve(current.step.loadItems())
      .then((items) => {
        if (token !== this.stepLoadToken) return;
        this.loaded = { activeStep: current, items, isLoading: false };
        this.recomputeItems();
        this.refreshSurface();
      })
      .catch((error: unknown) => {
        if (token !== this.stepLoadToken) return;
        this.loaded = {
          activeStep: current,
          items: [],
          error: String(error),
          isLoading: false,
        };
        this.recomputeItems();
        this.refreshSurface();
      });
  }

  private getRootItems(query: string): CommandItemProps[] {
    const list = this.commandService.getRankedCommands(query);
    const shortcuts = new Map<string, string[]>();
    for (const binding of this.keybindingService.getBindings()) {
      if (!binding.command) continue;
      const formatted = formatHotkey(binding.key);
      if (!formatted) continue;
      const existing = shortcuts.get(binding.command) ?? [];
      if (!existing.includes(formatted)) existing.push(formatted);
      shortcuts.set(binding.command, existing);
    }
    const pinned = new Set(getPinnedCommands());
    return list.map(({ command, indices, isRecent }) => {
      const commandShortcuts = shortcuts.get(command.id);
      return {
        id: command.id,
        name: command.name,
        icon: command.icon,
        shortcut: commandShortcuts?.length
          ? commandShortcuts.join(", ")
          : undefined,
        canPin: true,
        indices,
        isPinned: pinned.has(command.id),
        isRecent,
      };
    });
  }

  private recomputeItems(): void {
    if (!this.isOpen) {
      this.items = [];
      return;
    }
    const current = this.current();
    if (current) {
      const stepItems =
        this.loaded.activeStep === current ? this.loaded.items : [];
      const visible = current.step.inputMode
        ? stepItems.map((item) => ({ item, indices: [] as number[] }))
        : fuzzyMatch(stepItems, this.query, (item) => item.name);
      this.items = visible.map(({ item, indices }) => ({
        id: item.id,
        name: item.name,
        icon: item.icon,
        category: item.category,
        badge: item.badge,
        isRecent: item.isRecent,
        indices,
      }));
      return;
    }
    this.items = this.getRootItems(this.query);
  }

  private placeholder(): string | undefined {
    return this.current()?.step.placeholder;
  }

  private emptyText(): string | undefined {
    return this.loaded.error ?? this.current()?.step.emptyText;
  }

  private loading(): boolean {
    const current = this.current();
    return (
      current !== undefined &&
      this.loaded.activeStep === current &&
      this.loaded.isLoading
    );
  }

  private refreshSurface(): void {
    if (this.refreshing) {
      this.pendingRefresh = true;
      return;
    }
    this.refreshing = true;
    try {
      this.syncingNav = true;
      try {
        this.nav.setTotal(this.items.length);
      } finally {
        this.syncingNav = false;
      }
      this.surface.update({
        open: this.isOpen,
        query: this.query,
        items: this.items,
        selectedIndex: this.nav.selectedIndex,
        scrollRequest: this.nav.scrollRequest,
        placeholder: this.placeholder(),
        emptyText: this.emptyText(),
        isLoading: this.loading(),
      });
    } finally {
      this.refreshing = false;
    }
    if (this.pendingRefresh) {
      this.pendingRefresh = false;
      this.refreshSurface();
    }
  }

  private setQuery(value: string): void {
    this.query = value;
    this.syncingNav = true;
    try {
      this.nav.reset();
    } finally {
      this.syncingNav = false;
    }
    this.recomputeItems();
    this.refreshSurface();
  }

  private resetNav(): void {
    this.syncingNav = true;
    try {
      this.nav.reset();
    } finally {
      this.syncingNav = false;
    }
  }

  private pushStep(step: CommandPaletteStep, commandId: string): void {
    this.stepStack = [...this.stepStack, { step, commandId }];
    this.query = "";
    this.resetNav();
    this.loaded = { activeStep: null, items: [], isLoading: false };
    this.recomputeItems();
    this.refreshSurface();
    this.loadCurrentStep();
  }

  private popStep(): void {
    this.stepStack = this.stepStack.slice(0, -1);
    this.stepLoadToken += 1;
    this.query = "";
    this.loaded = { activeStep: null, items: [], isLoading: false };
    this.resetNav();
    const current = this.current();
    this.recomputeItems();
    this.refreshSurface();
    if (current) this.loadCurrentStep();
  }

  private onBack(): void {
    if (this.current()) this.popStep();
    else this.store.getState().closePalette();
  }

  private close(): void {
    this.store.getState().closePalette();
  }

  private onRootSelect(item: CommandItemProps): CommandPaletteStep | undefined {
    const step = this.commandService.getPaletteStep(item.id);
    if (step) return step;
    this.commandService.execute(item.id);
    this.close();
    return undefined;
  }

  private complete(commandId: string): void {
    recordRecentCommand(commandId);
    this.close();
  }

  private async selectItem(selected: CommandItemProps): Promise<void> {
    const current = this.current();
    if (!current) {
      const step = this.onRootSelect(selected);
      if (step) this.pushStep(step, selected.id);
      return;
    }
    const stepItems =
      this.loaded.activeStep === current ? this.loaded.items : [];
    const option = stepItems.find((item) => item.id === selected.id);
    if (!option) return;
    try {
      const nextStep = await option.onSelect(this.query);
      if (nextStep) this.pushStep(nextStep, current.commandId);
      else this.complete(current.commandId);
    } catch (error) {
      this.loaded = {
        activeStep: current,
        items: [],
        error: String(error),
        isLoading: false,
      };
      this.recomputeItems();
      this.refreshSurface();
    }
  }

  private handleKeyDown(event: KeyboardEvent): void {
    const current = this.current();
    if (
      event.key === "Backspace" &&
      !this.query &&
      current &&
      !isComposingKey(event as unknown as PromptKeyEvent)
    ) {
      event.preventDefault();
      this.popStep();
      return;
    }
    this.nav.onKeyDown(event as unknown as PromptKeyEvent);
  }

  destroy(): void {
    this.unsubscribeStore();
    this.unsubscribePinned();
    this.unregisterScope();
    this.surface.destroy();
  }
}

export function createCommandPaletteController(
  deps: CommandPaletteControllerDeps,
): CommandPaletteController {
  return new CommandPaletteController(deps);
}
