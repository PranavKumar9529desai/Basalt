import { type Command, commandService } from "@workspace/commands";
import { useKeybindingService } from "@workspace/keybindings";
import { CommandPalette as BaseCommandPalette } from "@workspace/ui/components/command-palette/CommandPalette";
import { useEffect, useState } from "react";

export function CommandPalette() {
  const keybindingService = useKeybindingService();
  const [open, setOpen] = useState(false);

  // Register Ctrl+P: opens the palette (the cleanup closure unregisters so
  // the binding cannot outlive the component).
  useEffect(() => {
    keybindingService.registerAction("openCommandPalette", () => setOpen(true));
    return () => keybindingService.unregisterAction("openCommandPalette");
  }, [keybindingService]);

  // Re-read the command registry on each open, so the palette shows the
  // registry's current contents (the registry is populated at import time,
  // so a cached array would go stale if a module reloaded).
  const commands = open ? commandService.getCommands() : [];

  return (
    <BaseCommandPalette
      commands={commands.map((c: Command) => ({
        id: c.id,
        name: c.name,
        icon: c.icon,
        shortcut: undefined,
        category: c.category,
      }))}
      onSelect={(id) => commandService.execute(id)}
      open={open}
      onOpenChange={setOpen}
    />
  );
}
