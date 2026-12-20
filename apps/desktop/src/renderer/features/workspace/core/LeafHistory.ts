import {
  folderPathFromUri,
  isSameOrDescendantPath,
  label,
  movedPath,
  type PathMove,
} from "@workspace/utils";
import {
  LEAF_HISTORY_LIMIT,
  cloneLeafHistoryEntry,
  historyEntriesEqual,
  leafHistoryWindow,
  normalizeHistoryEntry,
  type LeafHistoryEntry,
  type LeafHistorySnapshot,
} from "./LeafNavigation";

export type { LeafHistoryEntry, LeafHistorySnapshot } from "./LeafNavigation";

function isDeletedEntryPath(
  path: string,
  deletedPaths: readonly string[],
): boolean {
  if (path.startsWith("view://")) return false;
  const target = folderPathFromUri(path);
  return deletedPaths.some((deleted) =>
    isSameOrDescendantPath(target, folderPathFromUri(deleted)),
  );
}

/**
 * One leaf's own back/forward stack. The stack lives on the leaf instance, so
 * it survives the leaf being reparented between panes and docks (ADR-0139).
 * Windowing, de-duplication, move repointing, and deletion pruning are
 * invariants of the stack itself.
 */
export class LeafHistory {
  private entries: LeafHistoryEntry[] = [];
  private position = -1;

  get current(): LeafHistoryEntry | undefined {
    return this.position >= 0 ? this.entries[this.position] : undefined;
  }

  get index(): number {
    return this.position;
  }

  get length(): number {
    return this.entries.length;
  }

  canGoBack(): boolean {
    return this.position > 0;
  }

  canGoForward(): boolean {
    return this.position >= 0 && this.position < this.entries.length - 1;
  }

  /** Append a stop; a repeat of the current stop is a no-op. */
  push(entry: LeafHistoryEntry): boolean {
    const current = this.current;
    if (current && historyEntriesEqual(current, entry)) return false;
    this.entries.length = this.position + 1;
    this.entries.push(cloneLeafHistoryEntry(entry));
    if (this.entries.length > LEAF_HISTORY_LIMIT) {
      this.entries = this.entries.slice(-LEAF_HISTORY_LIMIT);
    }
    this.position = this.entries.length - 1;
    return true;
  }

  /** Seed the first entry when the stack is still empty (hydration). */
  seed(entry: LeafHistoryEntry): boolean {
    if (this.entries.length > 0) return false;
    return this.push(entry);
  }

  replaceCurrent(entry: LeafHistoryEntry): void {
    if (this.position < 0) {
      this.push(entry);
      return;
    }
    this.entries[this.position] = cloneLeafHistoryEntry(entry);
  }

  goTo(index: number): LeafHistoryEntry | undefined {
    if (index < 0 || index >= this.entries.length || index === this.position) {
      return this.current;
    }
    this.position = index;
    return this.current;
  }

  /** Rewrite every stop naming a moved path; true when any entry changed. */
  repoint(moves: readonly PathMove[]): boolean {
    if (moves.length === 0) return false;
    let changed = false;
    this.entries = this.entries.map((entry) => {
      if (!entry.path) return entry;
      const moved = movedPath(entry.path, moves);
      if (!moved || moved === entry.path) return entry;
      changed = true;
      return { ...entry, path: moved, title: label(moved) };
    });
    return changed;
  }

  /** Drop stops naming deleted paths (or descendants of deleted folders). */
  prune(deletedPaths: readonly string[]): boolean {
    if (deletedPaths.length === 0 || this.entries.length === 0) return false;
    let changed = false;
    let currentKept = this.position >= 0 && this.position < this.entries.length;
    let keptBeforeOrAt = 0;
    const kept: LeafHistoryEntry[] = [];
    this.entries.forEach((entry, index) => {
      if (entry.path && isDeletedEntryPath(entry.path, deletedPaths)) {
        changed = true;
        if (index === this.position) currentKept = false;
        return;
      }
      kept.push(entry);
      if (index <= this.position) keptBeforeOrAt += 1;
    });
    if (!changed) return false;
    this.entries = kept;
    if (kept.length === 0) this.position = -1;
    else if (currentKept) this.position = keptBeforeOrAt - 1;
    else this.position = Math.min(Math.max(this.position, 0), kept.length - 1);
    return true;
  }

  serialize(): LeafHistorySnapshot<LeafHistoryEntry> {
    return {
      entries: this.entries.map(cloneLeafHistoryEntry),
      index: this.position,
    };
  }

  restore(snapshot: LeafHistorySnapshot<LeafHistoryEntry>): void {
    const windowed = leafHistoryWindow(
      snapshot.entries.map(cloneLeafHistoryEntry),
      snapshot.index,
    );
    this.entries = windowed.entries;
    this.position = windowed.index;
  }

  /** Upgrade persisted history (typed or legacy flat entries) and bound it. */
  static deserialize(
    value: unknown,
    fallbackViewType = "markdown",
  ): LeafHistory | null {
    if (!value || typeof value !== "object") return null;
    const record = value as { entries?: unknown; index?: unknown };
    if (!Array.isArray(record.entries)) return null;
    const entries: LeafHistoryEntry[] = [];
    const originalIndexes: number[] = [];
    record.entries.forEach((raw, originalIndex) => {
      const entry = normalizeHistoryEntry(raw, fallbackViewType);
      if (!entry) return;
      entries.push(entry);
      originalIndexes.push(originalIndex);
    });
    if (entries.length === 0) return null;
    const rawIndex =
      typeof record.index === "number" && Number.isFinite(record.index)
        ? Math.floor(record.index)
        : entries.length - 1;
    let index = entries.length - 1;
    if (rawIndex >= 0 && rawIndex < record.entries.length) {
      const exact = originalIndexes.indexOf(rawIndex);
      if (exact !== -1) {
        index = exact;
      } else {
        const previous = originalIndexes.findLastIndex(
          (originalIndex) => originalIndex <= rawIndex,
        );
        index = previous !== -1 ? previous : 0;
      }
    }
    const history = new LeafHistory();
    history.restore(leafHistoryWindow(entries, index));
    return history;
  }
}
