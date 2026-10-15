import {
  commandService,
  getPinnedCommands,
  recordRecentCommand,
  togglePinnedCommand,
} from "@workspace/commands";
import { useKeybindingService } from "@workspace/keybindings";
import { CommandPalette as BaseCommandPalette } from "@workspace/ui/components/command-palette";
import type { CommandItemProps } from "@workspace/ui/components/command-palette";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useCommandPaletteSteps } from "../hooks/useCommandPaletteSteps";
export function CommandPalette() {
  const keybindingService = useKeybindingService();
  const [open, setOpen] = useState(false);
  const [pinnedSet, setPinnedSet] = useState<Set<string>>(() => new Set(getPinnedCommands()));

  useEffect(() => {
    keybindingService.registerAction("openCommandPalette", () => setOpen(true));
    return () => keybindingService.unregisterAction("openCommandPalette");
  }, [keybindingService]);

  useEffect(() => {
    if (open) {
      setPinnedSet(new Set(getPinnedCommands()));
    }
  }, [open]);

  const baseCommands = useMemo(() => {
    if (!open) return [];
    return commandService.getRankedCommands("");
  }, [open]);

  const getRootItems = useCallback((query: string): CommandItemProps[] => {
    const list = query.trim() ? commandService.getRankedCommands(query) : baseCommands;
    return list.map(({ command, indices, isRecent }) => ({
      id: command.id,
      name: command.name,
      icon: command.icon,
      shortcut: keybindingService.bindingForCommand(command.id)?.key,
      category: undefined,
      canPin: true,
      indices,
      isPinned: pinnedSet.has(command.id),
      isRecent,
    }));
  }, [baseCommands, keybindingService, pinnedSet]);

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
    setPinnedSet((prev) => {
      const next = new Set(prev);
      if (next.has(item.id)) {
        next.delete(item.id);
      } else {
        next.add(item.id);
      }
      return next;
    });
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
      breadcrumbs={steps.breadcrumbs}
      placeholder={steps.placeholder}
      emptyText={steps.emptyText}
      isLoading={steps.isLoading}
    />
  );
}
