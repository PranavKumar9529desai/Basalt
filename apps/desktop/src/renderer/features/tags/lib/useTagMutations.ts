import { expectSuccess } from "@workspace/platform";
import {
  getViewServices,
  getViewEndpoints,
} from "@workspace/views";
import { useState } from "react";
import type { TagEntry } from "../types";

export interface ClashModalState {
  source: string;
  target: string;
}

export interface RenamePlanState {
  source: string;
  target: string;
  notes: number;
  subtags: number;
}

export interface TagMutations {
  renamingTag: string | null;
  renameValue: string;
  setRenameValue: (value: string) => void;
  clashModal: ClashModalState | null;
  setClashModal: (clash: ClashModalState | null) => void;
  deletingTag: string | null;
  setDeletingTag: (tag: string | null) => void;
  renamePlan: RenamePlanState | null;
  setRenamePlan: (plan: RenamePlanState | null) => void;
  canUndo: boolean;
  handleStartRename: (tag: string) => void;
  handleCommitRename: () => Promise<void>;
  handleApplyRename: () => Promise<void>;
  handleUndoRename: () => Promise<void>;
  handleConfirmMerge: () => Promise<void>;
  handleConfirmDelete: () => Promise<void>;
  handleCancelRename: () => void;
}

/**
 * Tag rename/merge/delete/undo flows for the Tags pane. Writes go through
 * the platform mutation endpoints; on success the counts pull refreshes
 * (the view's visible pull owns the read side). Errors surface through the
 * caller's banner state.
 */
export function useTagMutations({
  tags,
  onChanged,
  onError,
}: {
  tags: TagEntry[] | null;
  onChanged: () => void;
  onError: (message: string) => void;
}): TagMutations {
  const queries = () =>
    getViewServices()?.endpoints?.queries ?? getViewEndpoints().queries;
  const [renamingTag, setRenamingTag] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [clashModal, setClashModal] = useState<ClashModalState | null>(null);
  const [deletingTag, setDeletingTag] = useState<string | null>(null);
  const [renamePlan, setRenamePlan] = useState<RenamePlanState | null>(null);
  const [canUndo, setCanUndo] = useState(false);

  const handleStartRename = (tag: string) => {
    setRenamingTag(tag);
    setRenameValue(tag);
  };

  const handleCancelRename = () => setRenamingTag(null);

  const handleCommitRename = async () => {
    if (!renamingTag) return;
    const clean = renameValue.trim().replace(/^#+/, "");
    if (!clean || clean === renamingTag) {
      setRenamingTag(null);
      return;
    }
    // Clash check (willMergeTags rule): renaming onto an existing tag
    // requires explicit confirmation before merging.
    const clash = tags?.find(
      (entry) =>
        entry.tag.toLowerCase() === clean.toLowerCase() &&
        entry.tag !== renamingTag,
    );
    if (clash) {
      setClashModal({ source: renamingTag, target: clash.tag });
      setRenamingTag(null);
      return;
    }

    try {
      const plan = await queries()
        .plan_tag_rename({
          old_tag: renamingTag,
          new_tag: clean,
        })
        .then(expectSuccess);
      setRenamePlan({
        source: plan.old_tag,
        target: plan.new_tag,
        notes: Number(plan.notes),
        subtags: Number(plan.subtags),
      });
      setRenamingTag(null);
    } catch (err) {
      onError(String(err));
    }
  };

  const handleApplyRename = async () => {
    if (!renamePlan) return;
    try {
      await queries()
        .tag_rename({
          old_tag: renamePlan.source,
          new_tag: renamePlan.target,
        })
        .then(expectSuccess);
      setCanUndo(true);
      onChanged();
      setRenamePlan(null);
    } catch (err) {
      onError(String(err));
    }
  };

  const handleUndoRename = async () => {
    if (!canUndo) return;
    try {
      await queries().undo_tag_rename().then(expectSuccess);
      setCanUndo(false);
      onChanged();
    } catch (err) {
      const message = String(err);
      if (message.includes("nothing to undo")) {
        // The snapshot was taken by an earlier session or another pane; the
        // toolbar state, not an error banner, is the feedback.
        setCanUndo(false);
      } else {
        onError(message);
      }
    }
  };

  const handleConfirmMerge = async () => {
    if (!clashModal) return;
    try {
      await queries()
        .tag_rename({
          old_tag: clashModal.source,
          new_tag: clashModal.target,
        })
        .then(expectSuccess);
      setCanUndo(true);
      onChanged();
    } catch (err) {
      onError(String(err));
    } finally {
      setClashModal(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingTag) return;
    try {
      await queries().tag_delete({ tag: deletingTag }).then(expectSuccess);
      setCanUndo(true);
      onChanged();
    } catch (err) {
      onError(String(err));
    } finally {
      setDeletingTag(null);
    }
  };

  return {
    renamingTag,
    renameValue,
    setRenameValue,
    clashModal,
    setClashModal,
    deletingTag,
    setDeletingTag,
    renamePlan,
    setRenamePlan,
    canUndo,
    handleStartRename,
    handleCommitRename,
    handleApplyRename,
    handleUndoRename,
    handleConfirmMerge,
    handleConfirmDelete,
    handleCancelRename,
  };
}
