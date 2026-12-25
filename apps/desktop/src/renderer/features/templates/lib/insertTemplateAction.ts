import { findActiveMarkdownEditor, activeNoteTitle } from "@workspace/editor";
import { hasFrontmatterOpener } from "@workspace/editor/pure";
import { useTemplateRecentsStore } from "../store";
import { expandTemplate } from "./expand-template";
import { splitTemplateFrontmatter } from "./split-frontmatter";
import { requireTemplatePorts } from "./templatePorts";

/**
 * Read a template and insert its expanded content into the active editor.
 * `{{title}}` resolves from the active note's first H1.
 */
export async function insertTemplate(name: string): Promise<void> {
  useTemplateRecentsStore.getState().recordRecent(name);
  const view = findActiveMarkdownEditor();
  if (!view) return; // nothing to insert into — command stays silent

  const raw = await requireTemplatePorts().readTemplate(name);
  const expanded = expandTemplate(raw, {
    title: activeNoteTitle(findActiveMarkdownEditor()),
    now: new Date(),
  });
  const { frontmatter, body } = splitTemplateFrontmatter(expanded);

  const doc = view.state.doc;
  const pos = view.state.selection.main.head;
  const hasExistingFrontmatter = hasFrontmatterOpener(doc.toString());

  if (frontmatter && !hasExistingFrontmatter && pos > 0) {
    const block = frontmatter + "\n\n";
    view.dispatch({ changes: { from: 0, insert: block } });
    const bodyPos = pos + block.length;
    view.dispatch({
      changes: { from: bodyPos, insert: body },
      selection: { anchor: bodyPos + body.length },
    });
  } else if (frontmatter && hasExistingFrontmatter) {
    view.dispatch({
      changes: { from: pos, insert: body },
      selection: { anchor: pos + body.length },
    });
  } else {
    view.dispatch({
      changes: { from: pos, insert: expanded },
      selection: { anchor: pos + expanded.length },
    });
  }
}
