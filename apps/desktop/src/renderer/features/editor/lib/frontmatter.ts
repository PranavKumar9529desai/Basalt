import type { EditorCapabilities } from "@workspace/editor";
import {
  frontmatterBounds,
  hasFrontmatterOpener,
} from "@workspace/editor/pure";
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
  capabilities: EditorCapabilities,
  key: string,
  value?: FrontmatterValue,
  newKey?: string,
): void {
  // The model comes from the document text, not from a mounted decoration:
  // the properties panel must work even when the frontmatter block is scrolled
  // out of the rendered window.
  const model = readFrontmatterModel(capabilities);
  if (!model) return;
  surgicalEditWithModel(capabilities, key, value, newKey, model);
}

/** Parse the top-of-document YAML block without touching the preview window. */
function readFrontmatterModel(
  capabilities: EditorCapabilities,
): FrontmatterModel | null {
  const text = capabilities.sliceString(0, capabilities.length);
  if (!hasFrontmatterOpener(text)) return null;
  const bounds = frontmatterBounds(text);
  if (!bounds) return null;
  return parseFrontmatter(capabilities.sliceString(0, bounds.bodyStart));
}

function surgicalEditWithModel(
  capabilities: EditorCapabilities,
  key: string,
  value: FrontmatterValue | undefined,
  newKey: string | undefined,
  model: FrontmatterModel,
): void {
  const text = capabilities.sliceString(0, capabilities.length);
  const bounds = frontmatterBounds(text);
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const bom = text.startsWith("\uFEFF") ? 1 : 0;
  const entry = model.entries.find((e) => e.key === key);

  if (value === undefined) {
    if (!entry) return;
    const from = capabilities.lineAt(entry.keySpan.start).from;
    const to = capabilities.lineAt(entry.valueSpan.end).to + 1; // include trailing newline
    capabilities.dispatch({ changes: { from, to } });
    return;
  }

  const serialized = serializeFrontmatterValue(value);
  if (entry) {
    // Replace the whole entry (key line through the last continuation line),
    // not just the value bytes: an empty property template is `tags:` with no
    // space after the colon, and inserting at the value span produces
    // `tags:[…]` — not a YAML mapping, which makes the index drop the whole
    // block. Writing `key: value` also covers renames in one change and
    // collapses a block list to a flow list.
    const from = capabilities.lineAt(entry.keySpan.start).from;
    const to = capabilities.lineAt(entry.valueSpan.end).to;
    capabilities.dispatch({
      changes: { from, to, insert: `${newKey ?? key}: ${serialized}` },
    });
    return;
  }

  if (!model.blockSpan) {
    // No block yet — create one so the properties panel can add from scratch,
    // behind a leading BOM so it stays at byte 0 of the note.
    capabilities.dispatch({
      changes: {
        from: bom,
        insert: `---${eol}${newKey ?? key}: ${serialized}${eol}---${eol}${eol}`,
      },
    });
    return;
  }
  capabilities.dispatch({
    changes: {
      from: bounds?.closeStart ?? model.blockSpan.end,
      insert: `${newKey ?? key}: ${serialized}${eol}`,
    },
  });
}

/** Edit a property on the given editor (injected into `packages/editor` as
 * `EditorConfig.editFrontmatter`). `value` undefined removes the property;
 * `newKey` renames an existing key. The editor model re-parses synchronously
 * in the same transaction, so the panel/inline widget re-render with the new
 * value — no raw-YAML flash (ADR-015 rule 2). */
export function editFrontmatter(
  capabilities: EditorCapabilities,
  key: string,
  value?: FrontmatterValue,
  newKey?: string,
): void {
  surgicalEdit(capabilities, key, value, newKey);
}
