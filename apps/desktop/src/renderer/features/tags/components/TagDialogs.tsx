import { ConfirmDialog } from "@workspace/ui/components/confirm-dialog";

export interface TagRenamePlanState {
  source: string;
  target: string;
  notes: number;
  subtags: number;
}

interface TagDialogsProps {
  clash: { source: string; target: string } | null;
  onClashOpenChange: (open: boolean) => void;
  onMerge: () => void;
  renamePlan: TagRenamePlanState | null;
  onRenameOpenChange: (open: boolean) => void;
  onRenameConfirm: () => void;
  deletingTag: string | null;
  onDeleteOpenChange: (open: boolean) => void;
  onDeleteConfirm: () => void;
  isLoading: boolean;
}

/** The three confirmations the Tags pane owns: merge, rename, delete. */
export function TagDialogs({
  clash,
  onClashOpenChange,
  onMerge,
  renamePlan,
  onRenameOpenChange,
  onRenameConfirm,
  deletingTag,
  onDeleteOpenChange,
  onDeleteConfirm,
  isLoading,
}: TagDialogsProps) {
  return (
    <>
      {clash && (
        <ConfirmDialog
          open
          onOpenChange={onClashOpenChange}
          title="Merge tags"
          description={`Tag #${clash.target} already exists. Renaming #${clash.source} to #${clash.target} will merge all notes carrying both tags. Do you want to continue?`}
          confirmLabel="Merge"
          confirmText={`Merges #${clash.source} into #${clash.target}`}
          isLoading={isLoading}
          onConfirm={onMerge}
        />
      )}

      {renamePlan && (
        <ConfirmDialog
          open
          onOpenChange={onRenameOpenChange}
          title="Rename tag"
          description={`Rename #${renamePlan.source} to #${renamePlan.target}? ${
            renamePlan.notes
          } note${renamePlan.notes === 1 ? "" : "s"} will be rewritten${
            renamePlan.subtags > 0
              ? `, including ${renamePlan.subtags} subtag${
                  renamePlan.subtags === 1 ? "" : "s"
                }`
              : ""
          }. The previous text stays available through Undo.`}
          confirmLabel="Rename"
          confirmText={`Rewrites every note carrying #${renamePlan.source} to #${renamePlan.target}`}
          isLoading={isLoading}
          onConfirm={onRenameConfirm}
        />
      )}

      {deletingTag && (
        <ConfirmDialog
          open
          onOpenChange={onDeleteOpenChange}
          title={`Delete #${deletingTag}?`}
          description={`Are you sure you want to delete #${deletingTag}? It will be removed from all notes across the vault.`}
          confirmLabel="Delete"
          variant="destructive"
          isLoading={isLoading}
          onConfirm={onDeleteConfirm}
        />
      )}
    </>
  );
}
