/**
 * `seams.smoke` — assert the app surfaces behind the four consolidated seams
 * (task signifiers, block languages, command icons, hotkeys) in one connection.
 *
 *   bun run agent:run scripts/agent/scenarios/seams-smoke.ts
 */
import { check, report } from "../checks";
import { session } from "../session";

const started = Date.now();
const api = await session();

const app = await api.call("app_state");
const note = app.activeNote?.path ?? null;
check("workspace has an active note", note !== null, String(note));

if (note) {
  const opened = await api.call("note_open", { path: note, mode: "current" });
  check("note opens through the app tool", opened.path === note, String(opened.path));

  const editor = await api.call("editor_state");
  check("editor is mounted for the note", editor.hasEditor === true, JSON.stringify(editor));

  const preview = await api.call("preview_state");
  check("preview build is readable", preview !== null, JSON.stringify(preview).slice(0, 200));
  check(
    "block widgets do not overlap",
    Array.isArray(preview.overlaps) && preview.overlaps.length === 0,
    JSON.stringify(preview.overlaps),
  );

  await api.call("editor_move", { key: "ArrowRight" });
  const after = await api.call("preview_state");
  check(
    "a real keypress keeps the preview consistent",
    Array.isArray(after.overlaps) && after.overlaps.length === 0,
    JSON.stringify(after.overlaps),
  );
}

const palette = await api.call("palette_search", { query: "task", limit: 5 });
check(
  "task commands resolve by id",
  Array.isArray(palette.items) && palette.items.some((item) => item.id === "tasks:set-priority"),
  JSON.stringify(palette.items?.map((item) => item.id)),
);

const content = await api.call("search_content", { query: "priority", limit: 5 });
check("content index returns files", content.total > 0, JSON.stringify(content.total));

process.exitCode = report("seams.smoke", Date.now() - started);
