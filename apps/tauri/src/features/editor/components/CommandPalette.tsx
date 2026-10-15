import {
  commandService,
  getRecentCommands,
  isPinnedCommand,
  type Command,
} from "@workspace/commands";
import { useKeybindingService } from "@workspace/keybindings";
import { CommandPalette as BaseCommandPalette } from "@workspace/ui/components/command-palette/CommandPalette";
import { useEffect, useState } from "react";
import { useCommandPaletteSteps } from "../lib/useCommandPaletteSteps";

export function CommandPalette() {
  const keybindingService = useKeybindingService();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    keybindingService.registerAction("openCommandPalette", () => setOpen(true));
    return () => keybindingService.unregisterAction("openCommandPalette");
  }, [keybindingService]);

  const commands: Command[] = open ? commandService.getRankedCommands("") : [];
  const rootItems = commands.map((command) => ({
    id: command.id,
    name: command.name,
    icon: command.icon,
    shortcut: keybindingService.bindingForCommand(command.id)?.key,
    category: command.category,
    isPinned: isPinnedCommand(command.id),
    isRecent: getRecentCommands().includes(command.id),
  }));

  const selectRootCommand = (item: { id: string }) => {
    commandService.execute(item.id);
    setOpen(false);
  };
  const steps = useCommandPaletteSteps(open, rootItems, selectRootCommand, () => setOpen(false));

  return (
    <BaseCommandPalette
      open={open}
      onOpenChange={setOpen}
      query={steps.query}
      onQueryChange={steps.setQuery}
      items={steps.items}
      selectedIndex={steps.selectedIndex}
      onSelect={steps.selectItem}
      onKeyDown={steps.onKeyDown}
      breadcrumbs={steps.breadcrumbs}
      placeholder={steps.placeholder}
      emptyText={steps.emptyText}
    />
  );
}
