import {
  commandService,
  recordRecentCommand,
  togglePinnedCommand,
  usePinnedCommands,
} from "@workspace/commands";
import {
  formatHotkey,
  useKeybindingScope,
  useKeybindingService,
} from "@workspace/keybindings";
import { CommandPalette as BaseCommandPalette } from "@workspace/ui/components/command-palette";
import type { CommandItemProps } from "@workspace/ui/components/command-palette";
import { useCallback, useMemo } from "react";
import { useCommandPaletteSteps } from "../hooks/useCommandPaletteSteps";
import { useCommandPaletteStore } from "../store";

export function CommandPalette() {
  const keybindingService = useKeybindingService();
  const open = useCommandPaletteStore((s) => s.open);
  const initialStepId = useCommandPaletteStore((s) => s.initialStepId);
  const openPalette = useCommandPaletteStore((s) => s.openPalette);
  const closePalette = useCommandPaletteStore((s) => s.closePalette);
  const pinnedCommands = usePinnedCommands();

  const pinnedSet = useMemo(() => new Set(pinnedCommands), [pinnedCommands]);

  const baseCommands = useMemo(() => {
    if (!open || !pinnedCommands) return [];
    return commandService.getRankedCommands("");
  }, [open, pinnedCommands]);

  const getRootItems = useCallback(
    (query: string): CommandItemProps[] => {
      const list = query.trim() ? commandService.getRankedCommands(query) : baseCommands;
      const shortcuts = new Map<string, string[]>();
      for (const binding of keybindingService.getBindings()) {
        if (!binding.command) continue;
        const formatted = formatHotkey(binding.key);
        if (!formatted) continue;
        const existing = shortcuts.get(binding.command) ?? [];
        if (!existing.includes(formatted)) existing.push(formatted);
        shortcuts.set(binding.command, existing);
      }
      return list.map(({ command, indices, isRecent }) => {
        const isPinned = pinnedSet.has(command.id);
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
          isPinned,
          isRecent,
        };
      });
    },
    [baseCommands, keybindingService, pinnedSet],
  );

  const onRootSelect = useCallback((item: CommandItemProps) => {
    const step = commandService.getPaletteStep(item.id);
    if (step) return step;
    commandService.execute(item.id);
    closePalette();
    return undefined;
  }, [closePalette]);

  const onComplete = useCallback((commandId: string) => {
    recordRecentCommand(commandId);
    closePalette();
  }, [closePalette]);

  const onTogglePin = useCallback((item: CommandItemProps) => {
    togglePinnedCommand(item.id);
  }, []);

  const steps = useCommandPaletteSteps(open, getRootItems, onRootSelect, onComplete, closePalette, initialStepId);
  const { onBack } = steps;

  // Isolated scope: while the palette is open, Escape pops a step or closes
  // and cannot fall through to a background binding. IME composition is left
  // to the input so it can cancel composition instead.
  const paletteBindings = useMemo(
    () => ({
      Escape: (event: KeyboardEvent) => {
        if (
          event.isComposing ||
          event.keyCode === 229 ||
          event.which === 229
        ) {
          return false;
        }
        onBack();
        return true;
      },
    }),
    [onBack],
  );
  useKeybindingScope(paletteBindings, {
    name: "CommandPalette",
    isolate: true,
    enabled: open,
  });

  return (
    <BaseCommandPalette
      open={open}
      onOpenChange={(next) => (next ? openPalette() : closePalette())}
      query={steps.query}
      onQueryChange={steps.setQuery}
      items={steps.items}
      selectedIndex={steps.selectedIndex}
      scrollRequest={steps.scrollRequest}
      onHoverIndex={steps.onHover}
      onSelect={steps.onSelect}
      onTogglePin={onTogglePin}
      onKeyDown={steps.onKeyDown}
      placeholder={steps.placeholder}
      emptyText={steps.emptyText}
      isLoading={steps.isLoading}
    />
  );
}
