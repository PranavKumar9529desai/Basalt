import { Icon } from "@workspace/ui/components/icons";
import { commandDeclaration, COMMANDS } from "@workspace/commands";
import {
  ContextKey,
  createCommandContributionHost,
  createCommandDeclarationServices,
  featureOwnerId,
} from "@workspace/keybindings";
import { useKeybindingService } from "@workspace/keybindings/react";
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
    keybindingService.setContext(ContextKey.ModalOpen, true);
    const modalScope = keybindingService.pushScope(undefined, "SettingsModal", true);
    modalScope.register("Escape", () => {
      close();
      return true;
    });
    const contributions = createCommandContributionHost({
      services: createCommandDeclarationServices(
        keybindingService.getCommandService(),
        keybindingService,
      ),
    });
    const registration = contributions.apply(
      featureOwnerId("settings"),
      [
        commandDeclaration("modal:close", {
          available: () => true,
          defaultBindings: [{ key: "Escape", when: "modalOpen" }],
          action: close,
        }),
      ],
      { manifest: COMMANDS.filter((entry) => entry.id === "modal:close") },
    );

    return () => {
      keybindingService.popScope(modalScope);
      keybindingService.setContext(ContextKey.ModalOpen, false);
      registration.dispose();
      contributions.dispose();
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
        overlayClassName="bg-[var(--sat-overlay-scrim)]"
        showCloseButton={false}
        aria-label="Settings"
        className="flex h-[85vh] w-[85vw] min-h-[480px] min-w-[720px] max-h-[85vh] max-w-[1100px] overflow-hidden rounded-xl border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] p-0 shadow-[var(--sat-shadow-md)] sm:max-w-none"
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
          <Icon name="x" size={16} />
        </Button>
      </DialogContent>
    </Dialog>
  );
}
