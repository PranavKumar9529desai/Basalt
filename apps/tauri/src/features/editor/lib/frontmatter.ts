import type { EditorView } from "@codemirror/view";
import {
  type FrontmatterModel,
  type FrontmatterValue,
  type ParseFrontmatterFn,
} from "@workspace/editor/types";
import { parseFrontmatterSync } from "./frontmatter-wasm";

// Re-export the loader so EditorView can await wasm before
// building EditorStates.
export { initFrontmatterWasm } from "./frontmatter-wasm";

/**
 * Injected synchronous parser for `packages/editor` (ADR-015 rule 2): the
 * Rust/WASM engine, called inside the decoration state field — never a JS
 * YAML re-implementation (ADR-005). All editor state now flows through the
 * per-view model (ADR-015 rule 10); there is no module-global cache or
 * mirror store on the feature side anymore.
 */
export const parseFrontmatter: ParseFrontmatterFn = (text) =>
  parseFrontmatterSync(text);

function serializeFrontmatterValue(value: FrontmatterValue): string {
  switch (value.type) {
    case "null":
      return '""';
    case "text":
      return JSON.stringify(value.value);
    case "list":
      return `[${value.items.map(serializeFrontmatterValue).join(", ")}]`;
    case "number":
      return String(value.value);
    case "checkbox":
      return value.value ? "true" : "false";
    case "date":
      return value.value;
    case "datetime":
      return value.value;
    case "link":
      return JSON.stringify(`[[${value.name}]]`);
  }
}

/**
 * Surgically edit a frontmatter property in place (ADR-015 rule 4): replace
 * only the value span, or insert a new line before the closing fence. Never
 * re-serializes the whole block, so formatting/CRLF elsewhere are preserved.
 * The model comes from the (per-view) model the editor keeps fresh on the
 * same transaction — no global "active view" indirection.
 */
function surgicalEdit(
  view: EditorView,
  key: string,
  value?: FrontmatterValue,
  newKey?: string,
): void {
  // The model comes from the document text, not from a mounted decoration:
  // the properties panel must work even when the frontmatter block is scrolled
  // out of the rendered window.
  const model = readFrontmatterModel(view);
  if (!model) return;
  surgicalEditWithModel(view, key, value, newKey, model);
}

/** Parse the top-of-document YAML block without touching the preview window. */
function readFrontmatterModel(view: EditorView): FrontmatterModel | null {
  const doc = view.state.doc;
  if (doc.lines < 2 || doc.line(1).text.trim() !== "---") return null;
  const last = Math.min(doc.lines, 200);
  let end = 0;
  for (let ln = 2; ln <= last; ln++) {
    const line = doc.line(ln);
    if (line.text.trim() === "---") {
      end = line.to + 1;
      break;
    }
  }
  if (!end) return null;
  return parseFrontmatter(doc.sliceString(0, end));
}

function surgicalEditWithModel(
  view: EditorView,
  key: string,
  value: FrontmatterValue | undefined,
  newKey: string | undefined,
  model: FrontmatterModel,
): void {
  const entry = model.entries.find((e) => e.key === key);

  if (value === undefined) {
    if (!entry) return;
    const doc = view.state.doc;
    const from = doc.lineAt(entry.keySpan.start).from;
    const to = doc.lineAt(entry.valueSpan.end).to + 1; // include trailing newline
    view.dispatch({ changes: { from, to } });
    return;
  }

  const serialized = serializeFrontmatterValue(value);
  if (entry) {
    const changes: { from: number; to: number; insert: string }[] = [];
    if (newKey && newKey !== entry.key) {
      // Rename: replace the key span (the key text only, not the colon).
      changes.push({
        from: entry.keySpan.start,
        to: entry.keySpan.end,
        insert: newKey,
      });
    }
    changes.push({
      from: entry.valueSpan.start,
      to: entry.valueSpan.end,
      insert: serialized,
    });
    view.dispatch({ changes });
    return;
  }

  if (!model.blockSpan) {
    // No block yet — create one so the properties panel can add from scratch.
    view.dispatch({
      changes: {
        from: 0,
        insert: `---\n${newKey ?? key}: ${serialized}\n---\n\n`,
      },
    });
    return;
  }
  view.dispatch({
    changes: {
      from: model.blockSpan.end,
      insert: `${newKey ?? key}: ${serialized}\n`,
    },
  });
}

/** Edit a property on the given editor view (injected into `packages/editor`
 * as `EditorConfig.editFrontmatter`). `value` undefined removes the property;
 * `newKey` renames an existing key. The editor model re-parses synchronously
 * in the same transaction, so the panel/inline widget re-render with the new
 * value — no raw-YAML flash (ADR-015 rule 2). */
export function editFrontmatter(
  view: EditorView,
  key: string,
  value?: FrontmatterValue,
  newKey?: string,
): void {
  surgicalEdit(view, key, value, newKey);
}
