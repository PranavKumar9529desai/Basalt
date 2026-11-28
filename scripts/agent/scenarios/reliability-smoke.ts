/**
 * `reliability.smoke` — command-router health after the index and task-path fixes.
 *
 *   bun run agent:run scripts/agent/scenarios/reliability-smoke.ts
 */
import { check, report } from "../checks";
import { session } from "../session";

interface SearchContent {
  total: number;
  returned: number;
  files: Array<{ path: string }>;
}

interface NotePayload {
  content: string;
  dirty: boolean;
}

interface EditorState {
  path: string;
  hasEditor: boolean;
}

interface PreviewState {
  overlaps: unknown[];
}

const started = Date.now();
const api = await session();
const path = "Fleeing/Think/The Monster.md";

const results = await api.call<SearchContent>("search_content", { query: "the" });
check(
  "full-text index is live after the change",
  results.total > 0 && results.files.length > 0,
  JSON.stringify({ total: results.total, returned: results.returned }),
);
check(
  "an indexed result carries a vault-relative path",
  results.files.some((file) => file.path === path),
  results.files.slice(0, 3).map((file) => file.path).join(", "),
);

await api.call("note_open", { path });
await api.call("tab_activate", { path });
const note = await api.call<NotePayload>("read_note", { path });
check(
  "the opened note body is served from the session cache",
  note.content.length > 0,
  `${note.content.length} chars, dirty=${note.dirty}`,
);

const editor = await api.call<EditorState>("editor_state");
check(
  "the editor mounts the vault-relative note",
  editor.hasEditor === true && editor.path === path,
  JSON.stringify(editor),
);

const preview = await api.call<PreviewState>("preview_state");
check(
  "the preview has no overlapping replaces",
  Array.isArray(preview.overlaps) && preview.overlaps.length === 0,
  JSON.stringify(preview.overlaps),
);

process.exitCode = report("reliability.smoke", Date.now() - started);
