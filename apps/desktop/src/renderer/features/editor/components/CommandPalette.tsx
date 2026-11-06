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
import { useCallback, useEffect, useMemo, useState } from "react";
import { useCommandPaletteSteps } from "../hooks/useCommandPaletteSteps";

export function CommandPalette() {
  const keybindingService = useKeybindingService();
  const [open, setOpen] = useState(false);
  const pinnedCommands = usePinnedCommands();

  useEffect(() => {
    const openPalette = () => setOpen(true);
    commandService.registerCommand("command-palette:open", openPalette);
    keybindingService.registerAction("openCommandPalette", openPalette);
    return () => {
      commandService.unregister("command-palette:open");
      keybindingService.unregisterAction("openCommandPalette");
    };
  }, [keybindingService]);

  // Isolated scope: while the palette is open, Escape closes it and cannot fall
  // through to a background binding. Registration/teardown is the hook's job.
  const paletteBindings = useMemo(
    () => ({
      Escape: () => {
        setOpen(false);
        return true;
      },
    }),
    [],
  );
  useKeybindingScope(paletteBindings, {
    name: "CommandPalette",
    isolate: true,
    enabled: open,
  });
  const pinnedSet = useMemo(() => new Set(pinnedCommands), [pinnedCommands]);

  const baseCommands = useMemo(() => {
    if (!open || !pinnedCommands) return [];
    return commandService.getRankedCommands("");
  }, [open, pinnedCommands]);

  const getRootItems = useCallback(
    (query: string): CommandItemProps[] => {
      const list = query.trim() ? commandService.getRankedCommands(query) : baseCommands;
      return list.map(({ command, indices, isRecent }) => {
        const isPinned = pinnedSet.has(command.id);
        const rawShortcut = keybindingService.bindingForCommand(command.id)?.key;
        return {
          id: command.id,
          name: command.name,
          icon: command.icon,
          shortcut: rawShortcut ? formatHotkey(rawShortcut) : undefined,
          category: isPinned ? "Pinned" : (command.category || undefined),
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
    setOpen(false);
    return undefined;
  }, []);

  const onComplete = useCallback((commandId: string) => {
    recordRecentCommand(commandId);
    setOpen(false);
  }, []);

  const onTogglePin = useCallback((item: CommandItemProps) => {
    togglePinnedCommand(item.id);
  }, []);

  const steps = useCommandPaletteSteps(open, getRootItems, onRootSelect, onComplete, () => setOpen(false));

  return (
    <BaseCommandPalette
      open={open}
      onOpenChange={setOpen}
      query={steps.query}
      onQueryChange={steps.setQuery}
      items={steps.items}
      selectedIndex={steps.selectedIndex}
      onSelect={steps.onSelect}
      onTogglePin={onTogglePin}
      onKeyDown={steps.onKeyDown}
      placeholder={steps.placeholder}
      emptyText={steps.emptyText}
      isLoading={steps.isLoading}
    />
  );
}
