import { findActiveMarkdownEditor, activeNoteTitle } from "@workspace/editor";
import { hasFrontmatterOpener } from "@workspace/editor/pure";
import type { TemplatesPresentation } from "../store";
import { expandTemplate } from "./expand-template";
import { splitTemplateFrontmatter } from "./split-frontmatter";

/**
 * Read a template and insert its expanded content into the active editor.
 * `{{title}}` resolves from the active note's first H1.
 */
export async function insertTemplate(
  name: string,
  presentation: TemplatesPresentation,
): Promise<void> {
  presentation.recents.getState().recordRecent(name);
  const view = findActiveMarkdownEditor();
  if (!view) return; // nothing to insert into — command stays silent

  const raw = await presentation.readTemplate(name);
  const expanded = expandTemplate(raw, {
    title: activeNoteTitle(findActiveMarkdownEditor()),
    now: new Date(),
  });
  const { frontmatter, body } = splitTemplateFrontmatter(expanded);

  const doc = view.state.doc;
  const pos = view.state.selection.main.head;
  const hasExistingFrontmatter =
    doc.lines > 1 && hasFrontmatterOpener(`${doc.line(1).text}\n`);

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
