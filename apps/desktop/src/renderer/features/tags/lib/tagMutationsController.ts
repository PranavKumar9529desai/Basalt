/**
 * Native controller for tag rename/merge/delete/undo flows (port of
 * `useTagMutations`, ADR-0151). Writes go through the platform mutation
 * endpoints; successful writes call `onChanged` so the counts pull refreshes.
 */
import { expectSuccess } from "@workspace/platform";
import type { TagEntry } from "../types";

export interface TagRenamePlanState {
  source: string;
  target: string;
  notes: number;
  subtags: number;
}

export interface ClashModalState {
  source: string;
  target: string;
}

export interface TagMutationsState {
  readonly renamingTag: string | null;
  readonly renameValue: string;
  readonly clashModal: ClashModalState | null;
  readonly deletingTag: string | null;
  readonly renamePlan: TagRenamePlanState | null;
  readonly canUndo: boolean;
}

export interface TagMutationsControllerOptions {
  readonly getTags: () => TagEntry[] | null;
  readonly getQueries: () => import("@workspace/platform").EndpointTables["queries"];
  readonly onChanged: () => void;
  readonly onError: (message: string) => void;
  readonly onChange: () => void;
}

export class TagMutationsController {
  private readonly getTags: () => TagEntry[] | null;
  private readonly getQueries: () => import("@workspace/platform").EndpointTables["queries"];
  private readonly onChanged: () => void;
  private readonly onError: (message: string) => void;
  private readonly onChange: () => void;

  private renamingTag: string | null = null;
  private renameValue = "";
  private clashModal: ClashModalState | null = null;
  private deletingTag: string | null = null;
  private renamePlan: TagRenamePlanState | null = null;
  private canUndo = false;
  private disposed = false;

  constructor(options: TagMutationsControllerOptions) {
    this.getTags = options.getTags;
    this.getQueries = options.getQueries;
    this.onChanged = options.onChanged;
    this.onError = options.onError;
    this.onChange = options.onChange;
  }

  getState(): TagMutationsState {
    return {
      renamingTag: this.renamingTag,
      renameValue: this.renameValue,
      clashModal: this.clashModal,
      deletingTag: this.deletingTag,
      renamePlan: this.renamePlan,
      canUndo: this.canUndo,
    };
  }

  private notify(): void {
    if (!this.disposed) this.onChange();
  }

  private queries() {
    return this.getQueries();
  }

  setRenameValue(value: string): void {
    this.renameValue = value;
  }

  startRename(tag: string): void {
    if (this.disposed) return;
    this.renamingTag = tag;
    this.renameValue = tag;
    this.notify();
  }

  cancelRename(): void {
    if (this.disposed || this.renamingTag === null) return;
    this.renamingTag = null;
    this.notify();
  }

  setClashModal(next: ClashModalState | null): void {
    if (this.disposed || this.clashModal === next) return;
    this.clashModal = next;
    this.notify();
  }

  setDeletingTag(tag: string | null): void {
    if (this.disposed || this.deletingTag === tag) return;
    this.deletingTag = tag;
    this.notify();
  }

  setRenamePlan(plan: TagRenamePlanState | null): void {
    if (this.disposed || this.renamePlan === plan) return;
    this.renamePlan = plan;
    this.notify();
  }

  async commitRename(): Promise<void> {
    if (this.disposed || !this.renamingTag) return;
    const source = this.renamingTag;
    const clean = this.renameValue.trim().replace(/^#+/, "");
    if (!clean || clean === source) {
      this.renamingTag = null;
      this.notify();
      return;
    }
    const clash = this.getTags()?.find(
      (entry) =>
        entry.tag.toLowerCase() === clean.toLowerCase() && entry.tag !== source,
    );
    if (clash) {
      this.clashModal = { source, target: clash.tag };
      this.renamingTag = null;
      this.notify();
      return;
    }
    try {
      const plan = await this.queries()
        .plan_tag_rename({ old_tag: source, new_tag: clean })
        .then(expectSuccess);
      if (this.disposed) return;
      this.renamePlan = {
        source: plan.old_tag,
        target: plan.new_tag,
        notes: Number(plan.notes),
        subtags: Number(plan.subtags),
      };
      this.renamingTag = null;
      this.notify();
    } catch (err) {
      if (!this.disposed) this.onError(String(err));
    }
  }

  async applyRename(): Promise<void> {
    if (this.disposed || !this.renamePlan) return;
    try {
      const plan = this.renamePlan;
      await this.queries()
        .tag_rename({ old_tag: plan.source, new_tag: plan.target })
        .then(expectSuccess);
      if (this.disposed) return;
      this.canUndo = true;
      this.onChanged();
      this.renamePlan = null;
      this.notify();
    } catch (err) {
      if (!this.disposed) this.onError(String(err));
    }
  }

  async undoRename(): Promise<void> {
    if (this.disposed || !this.canUndo) return;
    try {
      await this.queries().undo_tag_rename().then(expectSuccess);
      if (this.disposed) return;
      this.canUndo = false;
      this.onChanged();
      this.notify();
    } catch (err) {
      if (this.disposed) return;
      const message = String(err);
      if (message.includes("nothing to undo")) {
        this.canUndo = false;
        this.notify();
      } else {
        this.onError(message);
      }
    }
  }

  async confirmMerge(): Promise<void> {
    if (this.disposed || !this.clashModal) return;
    try {
      const clash = this.clashModal;
      await this.queries()
        .tag_rename({ old_tag: clash.source, new_tag: clash.target })
        .then(expectSuccess);
      if (this.disposed) return;
      this.canUndo = true;
      this.onChanged();
    } catch (err) {
      if (!this.disposed) this.onError(String(err));
    } finally {
      if (!this.disposed) {
        this.clashModal = null;
        this.notify();
      }
    }
  }

  async confirmDelete(): Promise<void> {
    if (this.disposed || !this.deletingTag) return;
    const tag = this.deletingTag;
    try {
      await this.queries().tag_delete({ tag }).then(expectSuccess);
      if (this.disposed) return;
      this.canUndo = true;
      this.onChanged();
    } catch (err) {
      if (!this.disposed) this.onError(String(err));
    } finally {
      if (!this.disposed) {
        this.deletingTag = null;
        this.notify();
      }
    }
  }

  dispose(): void {
    this.disposed = true;
  }
}

export function createTagMutationsController(
  options: TagMutationsControllerOptions,
): TagMutationsController {
  return new TagMutationsController(options);
}
