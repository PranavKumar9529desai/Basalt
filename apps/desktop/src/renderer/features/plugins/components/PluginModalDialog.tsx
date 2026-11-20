import { Button } from "@workspace/ui/components/ui/button";
import { Dialog, DialogFooter } from "@workspace/ui/components/ui/dialog";
import { DialogFrame } from "@workspace/ui/components/ui/dialog-frame";
import { usePluginsStore } from "../store";

/**
 * PluginModalDialog — surfaces modal dialogs triggered by WASM plugins calling `ui::show_modal(title, body)`.
 *
 * Adheres strictly to ADR-001 (Radix/shadcn primitives) and ADR-001 (--sat-* theme variables).
 */
export function PluginModalDialog() {
  const activeModal = usePluginsStore((s) => s.activeModal);
  const closeModal = usePluginsStore((s) => s.closeModal);

  if (!activeModal) return null;

  return (
    <Dialog open={true} onOpenChange={(open) => !open && closeModal()}>
      <DialogFrame title={activeModal.title}>
        <div className="py-2 sat-type-compact text-[var(--sat-text-secondary)] whitespace-pre-wrap leading-relaxed max-h-[60vh] overflow-y-auto">
          {activeModal.body}
        </div>
        <DialogFooter className="mt-4">
          <Button variant="sat-primary" onClick={closeModal}>
            OK
          </Button>
        </DialogFooter>
      </DialogFrame>
    </Dialog>
  );
}
