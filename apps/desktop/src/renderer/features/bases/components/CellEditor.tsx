import { useState } from "react";
import { Button } from "@workspace/ui/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/ui/dialog";

/** Small dialog for editing one Bases cell value before write-back. */
export function CellEditor({
  value,
  label,
  onCommit,
  onCancel,
}: {
  value: string;
  label: string;
  onCommit: (value: string) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(value);
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onCancel(); }}>
      <DialogContent className="sm:max-w-[300px]">
        <DialogHeader>
          <DialogTitle>Edit {label}</DialogTitle>
        </DialogHeader>
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          className="h-8 w-full rounded-sm border border-[var(--sat-layout-border)] bg-[var(--sat-surface-3)] px-2 text-[var(--sat-text-primary)]"
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              onCommit(draft);
            } else if (event.key === "Escape") {
              onCancel();
            }
          }}
        />
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="button" onClick={() => onCommit(draft)}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
