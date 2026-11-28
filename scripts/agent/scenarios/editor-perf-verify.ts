/**
 * `editor.perf-verify` — assert the live editor invariants after the
 * editor/note-open performance work, in one connection.
 *
 *   bun run agent:run scripts/agent/scenarios/editor-perf-verify.ts
 */
import { check, report } from "../checks";
import { session } from "../session";

const started = Date.now();
const api = await session();

const app = await api.call("app_state");
const note = app.activeNote?.path ?? null;
check("has an active note", note !== null, String(note));

if (note) {
  await api.call("note_open", { path: note });
  const editor = await api.call("editor_state");
  check("editor is mounted for the opened note", editor.hasEditor === true, JSON.stringify(editor));
  check("the opened note is the active editor", editor.path === note, `${editor.path} vs ${note}`);

  const preview = await api.call("preview_state");
  check("preview state is readable", preview !== null, JSON.stringify(preview).slice(0, 200));
  check("block widgets do not overlap", Array.isArray(preview.overlaps) && preview.overlaps.length === 0, JSON.stringify(preview.overlaps));

  await api.call("editor_move", { key: "ArrowRight" });
  const after = await api.call("preview_state");
  check("preview stays consistent after a real keystroke", Array.isArray(after.overlaps) && after.overlaps.length === 0, JSON.stringify(after.overlaps));
}

process.exitCode = report("editor.perf-verify", Date.now() - started);
