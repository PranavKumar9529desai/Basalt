import {
  commandService,
  recordRecentCommand,
  togglePinnedCommand,
} from "@workspace/commands";
import { useKeybindingService } from "@workspace/keybindings";
import { CommandPalette as BaseCommandPalette } from "@workspace/ui/components/command-palette";
import type { CommandItemProps } from "@workspace/ui/components/command-palette";
import { useCallback, useEffect, useState } from "react";
import { useCommandPaletteSteps } from "../hooks/useCommandPaletteSteps";

export function CommandPalette() {
  const keybindingService = useKeybindingService();
  const [open, setOpen] = useState(false);
  const [pinRevision, setPinRevision] = useState(0);

  useEffect(() => {
    keybindingService.registerAction("openCommandPalette", () => setOpen(true));
    return () => keybindingService.unregisterAction("openCommandPalette");
  }, [keybindingService]);

  const getRootItems = useCallback((query: string): CommandItemProps[] => {
    void pinRevision;
    return commandService.getRankedCommands(query).map(({ command, indices, isPinned, isRecent }) => ({
      id: command.id,
      name: command.name,
      icon: command.icon,
      shortcut: keybindingService.bindingForCommand(command.id)?.key,
      category: command.category,
      canPin: true,
      indices,
      isPinned,
      isRecent,
    }));
  }, [keybindingService, pinRevision]);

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
    setPinRevision((revision) => revision + 1);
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
