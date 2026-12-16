import type { EditorView } from "@codemirror/view";
import { resolveMentionRange } from "./linkFetch";

interface PendingMentionLink {
  line: number;
  startColumn?: number;
  endColumn?: number;
  matchText: string;
  target: string;
  resolve: (linked: boolean) => void;
}

/**
 * Queued mention-link rewrites: a link requested for a document that is not
 * currently rendered waits until that document is applied, then lands in one
 * dispatch. Owns the queue; the controller owns the view and applied path.
 */
export class MentionLinkQueue {
  private pending = new Map<string, PendingMentionLink[]>();

  constructor(
    private readonly getView: () => EditorView | null,
    private readonly getAppliedPath: () => string | null,
  ) {}

  linkMention(
    path: string,
    line: number,
    matchText: string,
    target: string,
    startColumn?: number,
    endColumn?: number,
  ): Promise<boolean> {
    if (this.getAppliedPath() === path && this.getView()) {
      return Promise.resolve(
        this.replaceInView(path, line, matchText, target, startColumn, endColumn),
      );
    }
    const { promise, resolve } = Promise.withResolvers<boolean>();
    const queued = this.pending.get(path) ?? [];
    queued.push({
      line,
      startColumn,
      endColumn,
      matchText,
      target,
      resolve,
    });
    this.pending.set(path, queued);
    return promise;
  }

  private replaceInView(
    path: string,
    line: number,
    matchText: string,
    target: string,
    startColumn?: number,
    endColumn?: number,
  ): boolean {
    const view = this.getView();
    if (
      !view ||
      this.getAppliedPath() !== path ||
      line < 1 ||
      line > view.state.doc.lines
    ) {
      return false;
    }
    const sourceLine = view.state.doc.line(line);
    const range = resolveMentionRange(
      sourceLine.text,
      matchText,
      startColumn,
      endColumn,
    );
    if (!range) return false;
    const from = sourceLine.from + range[0];
    const to = sourceLine.from + range[1];
    view.dispatch({
      changes: {
        from,
        to,
        insert: `[[${target}|${matchText}]]`,
      },
    });
    return true;
  }

  /** Drain queued links once their document is applied. */
  apply(path: string): void {
    const queued = this.pending.get(path);
    if (!queued) return;
    this.pending.delete(path);
    for (const edit of queued) {
      edit.resolve(
        this.replaceInView(
          path,
          edit.line,
          edit.matchText,
          edit.target,
          edit.startColumn,
          edit.endColumn,
        ),
      );
    }
  }

  /** A failed open: resolve this document's waiters false. */
  cancel(path: string): void {
    const queued = this.pending.get(path);
    if (!queued) return;
    this.pending.delete(path);
    queued.forEach((edit) => edit.resolve(false));
  }

  /** Rename/move: the queue follows the document's canonical path. */
  rekey(from: string, to: string): void {
    const queued = this.pending.get(from);
    if (!queued) return;
    this.pending.delete(from);
    this.pending.set(to, queued);
  }

  /** Unmount: every waiter resolves false instead of hanging forever. */
  cancelAll(): void {
    for (const queued of this.pending.values()) {
      queued.forEach((edit) => edit.resolve(false));
    }
    this.pending.clear();
  }
}
