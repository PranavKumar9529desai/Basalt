import { findActiveMarkdownEditor, activeNoteTitle } from "@workspace/editor";
import { hasFrontmatterOpener } from "@workspace/editor/pure";
import { expectSuccess } from "@workspace/platform";
import { getViewEndpoints } from "@workspace/views";
import { useTemplateRecentsStore } from "../store";
import { expandTemplate } from "./expand-template";
import { splitTemplateFrontmatter } from "./split-frontmatter";

/**
 * Read a template and insert its expanded content into the active editor.
 * `{{title}}` resolves from the active note's first H1.
 *
 * A template's leading frontmatter block is hoisted to the very top of the
 * note so it renders as the Properties widget — YAML frontmatter is
 * only recognized at byte-0 (ADR-015). If the note already has frontmatter,
 * the template's block is skipped (the note's own properties win) and only
 * the body is inserted at the cursor.
 */
export async function insertTemplate(name: string): Promise<void> {
  useTemplateRecentsStore.getState().recordRecent(name);
  const view = findActiveMarkdownEditor();
  if (!view) return; // nothing to insert into — command stays silent

  const raw = await getViewEndpoints()
    .queries.read_template({ name })
    .then(expectSuccess);
  const expanded = expandTemplate(raw, {
    title: activeNoteTitle(findActiveMarkdownEditor()),
    now: new Date(),
  });
  const { frontmatter, body } = splitTemplateFrontmatter(expanded);

  const doc = view.state.doc;
  const pos = view.state.selection.main.head;
  const hasExistingFrontmatter = hasFrontmatterOpener(doc.toString());

  if (frontmatter && !hasExistingFrontmatter && pos > 0) {
    // Hoist properties to the top; put the body at the cursor. Two dispatches
    // keep the ranges disjoint for any cursor position (a single dispatch
    // requires non-overlapping original-doc ranges).
    const block = frontmatter + "\n\n";
    view.dispatch({ changes: { from: 0, insert: block } });
    const bodyPos = pos + block.length; // cursor shifted by the hoisted block
    view.dispatch({
      changes: { from: bodyPos, insert: body },
      selection: { anchor: bodyPos + body.length },
    });
  } else if (frontmatter && hasExistingFrontmatter) {
    // Note already has properties — keep them, insert only the body.
    view.dispatch({
      changes: { from: pos, insert: body },
      selection: { anchor: pos + body.length },
    });
  } else {
    // No frontmatter to hoist (or empty note at the top) — insert as-is.
    view.dispatch({
      changes: { from: pos, insert: expanded },
      selection: { anchor: pos + expanded.length },
    });
  }
}
