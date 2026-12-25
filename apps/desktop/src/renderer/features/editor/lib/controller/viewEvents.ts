import { Annotation, Transaction, type ChangeSet, type EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { editorBenchmarkState } from "@workspace/editor/benchmark-state";
import type { ViewTabInfo } from "@workspace/app-api";

/** Marks a transaction dispatched by the document authority (disk adoption,
 *  reload): remote for history, but not a sibling edit that dirties the doc. */
export const authorityDocumentApply = Annotation.define<boolean>();

/**
 * Subscribes the controller to CM document-update events and funnels them to
 * the controller's per-tab edit handling. Pure wiring: benchmark dispatches
 * and non-document updates are filtered here, and every surviving edit
 * reaches `onEdit(tabId, state, isRemote, changes)` exactly once.
 */
export function createDocChangedListener(config: {
  getCurrentTab: () => ViewTabInfo | null;
  onEdit: (
    tabId: string,
    state: EditorState,
    isRemote: boolean,
    changes: ChangeSet,
    isAuthorityApply: boolean,
  ) => void;
  onSelectionChange?: (state: EditorState) => void;
}): Extension {
  return EditorView.updateListener.of((u) => {
    if (editorBenchmarkState.active) return;
    if (u.selectionSet && config.onSelectionChange) {
      config.onSelectionChange(u.state);
    }
    if (!u.docChanged) return;
    const t = config.getCurrentTab();
    if (!t) return;
    const isRemote = u.transactions.some((tr) =>
      Boolean(tr.annotation(Transaction.remote)),
    );
    const isAuthorityApply = u.transactions.some((tr) =>
      Boolean(tr.annotation(authorityDocumentApply)),
    );
    config.onEdit(t.id, u.state, isRemote, u.changes, isAuthorityApply);
  });
}
