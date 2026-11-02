import { IconX } from "@tabler/icons-react";
import { commandService } from "@workspace/commands";
import { useKeybindingService } from "@workspace/keybindings";
import { Button } from "@workspace/ui/components/ui/button";
import { Dialog, DialogContent } from "@workspace/ui/components/ui/dialog";
import { useEffect } from "react";
import { useSettingsModalStore } from "../store";
import { SettingsNav } from "./SettingsNav";
import { SettingsContent } from "./SettingsContent";

import { useShallow } from "zustand/react/shallow";
export function SettingsModal() {
  const { isOpen, close } = useSettingsModalStore(
    useShallow((s) => ({ isOpen: s.isOpen, close: s.close })),
  );
  const keybindingService = useKeybindingService();

  // Modal scope isolation: traps Escape to close SettingsModal without bubbling
  // to background document or other modals.
  useEffect(() => {
    if (!isOpen) return;
    keybindingService.setContext("modalOpen", true);
    const modalScope = keybindingService.pushScope(undefined, "SettingsModal", true);
    modalScope.register("Escape", () => {
      close();
      return true;
    });
    commandService.registerCommand("modal:close", close);
    keybindingService.registerAction("closeTopModal", close);

    return () => {
      keybindingService.popScope(modalScope);
      keybindingService.setContext("modalOpen", false);
      commandService.unregister("modal:close");
      keybindingService.unregisterAction("closeTopModal");
    };
  }, [isOpen, close, keybindingService]);
  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open: boolean) => {
        if (!open) close();
      }}
    >
      <DialogContent
        overlayClassName="bg-[color-mix(in_srgb,var(--sat-text-inverse)_40%,transparent)]"
        showCloseButton={false}
        aria-label="Settings"
        className="flex h-[85vh] w-[85vw] min-h-[480px] min-w-[720px] max-h-[85vh] max-w-[1100px] overflow-hidden rounded-xl border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] p-0 shadow-[var(--sat-layout-shadow-md)] sm:max-w-none"
      >
        <SettingsNav />
        <SettingsContent />
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={close}
          className="absolute right-3.5 top-3.5 z-10 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]"
          aria-label="Close settings"
        >
          <IconX size={16} />
        </Button>
      </DialogContent>
    </Dialog>
  );
}
