/**
 * `smoke.note-lifecycle` — nightly reach gate for one note's lifecycle:
 * open, type, autosave, read back.
 *
 *   bun run agent:run scripts/agent/scenarios/smoke-note-lifecycle.ts [--note "Smoke Note.md"] [--verdict <path>]
 *
 * Reach is explicit: the run fails unless a note was opened, a unique marker
 * was typed into its editor, and the marker is readable afterwards with the
 * document no longer dirty. When the run is bound to a dev instance, the
 * vault copy on disk must carry the marker too, so a session-cache-only
 * "save" cannot pass.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { arg } from "../args";
import { check, report, waitFor } from "../checks";
import { getActiveDevInstance, session } from "../session";

interface EditorPayload {
  path: string | null;
  hasEditor: boolean;
  dirty: boolean;
  deferred: boolean;
  chars: number;
  cursor: { line: number; column: number } | null;
}

interface NotePayload {
  path: string;
  content: string;
  dirty: boolean;
}

interface SearchPayload {
  items: { path: string }[];
}

const started = Date.now();
const api = await session();
const notePath = arg("note") ?? "Smoke Note.md";
const marker = `nightly-smoke ${new Date().toISOString()} ${Math.random().toString(36).slice(2, 10)}`;
const reach = { openedNote: false, typed: false, saved: false, savedToDisk: false };

try {
  const stem = notePath.endsWith(".md") ? notePath.slice(0, -3) : notePath;
  const matches = await api.call<SearchPayload>("search", { query: stem, limit: 20 });
  const exists = matches.items.some((item) => item.path === notePath);
  check(`vault index has ${notePath}`, exists, JSON.stringify(matches.items.map((item) => item.path)));

  if (exists) {
    const before = await api.call<NotePayload>("read_note", { path: notePath });
    check("marker is absent before typing", !before.content.includes(marker), "marker already present");

    await api.call("note_open", { path: notePath, mode: "tab" });
    const editor = await waitFor(
      "note editor mounted",
      () => api.call<EditorPayload>("editor_state"),
      (state) => state.path === notePath && state.hasEditor && !state.deferred && state.cursor !== null,
      { timeoutMs: 15_000 },
    );
    reach.openedNote = editor.path === notePath && editor.hasEditor;
    check("note opened with a mounted editor", reach.openedNote, JSON.stringify(editor));

    await api.call("editor_select", { path: notePath, line: 1, column: 1, focus: true });
    await api.cdp.send("Page.bringToFront");
    await api.cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true });
    // A cold mount can report a view before focus settles; typing before the
    // editor owns focus lands nowhere durable. Wait until it owns focus.
    await waitFor(
      "editor owns focus",
      () => api.cdp.evaluate<boolean>("document.activeElement?.classList.contains('cm-content') === true"),
      (focused) => focused,
      { timeoutMs: 5_000 },
    );
    const charsBefore = (await api.call<EditorPayload>("editor_state")).chars;
    const inserted = marker + "\n";
    await api.cdp.send("Input.insertText", { text: inserted });
    const typed = await waitFor(
      "typed marker grew the document",
      () => api.call<EditorPayload>("editor_state"),
      (state) => state.path === notePath && state.dirty && state.chars === charsBefore + inserted.length,
      { timeoutMs: 5_000 },
    );
    reach.typed = typed.dirty && typed.chars === charsBefore + inserted.length;
    check("real typing grew the document by the marker", reach.typed, JSON.stringify(typed));

    const saved = await waitFor(
      "autosave persisted the marker",
      () => api.call<NotePayload>("read_note", { path: notePath }),
      (note) => !note.dirty && note.content.includes(marker),
      { timeoutMs: 20_000, intervalMs: 250 },
    );
    reach.saved = !saved.dirty && saved.content.includes(marker);
    check("autosave made the marker readable and clean", reach.saved, JSON.stringify({ dirty: saved.dirty }));

    const vaultCopy = arg("vault") ?? getActiveDevInstance()?.vaultCopy;
    if (vaultCopy) {
      const diskPath = path.join(vaultCopy, notePath);
      const onDisk = existsSync(diskPath) ? readFileSync(diskPath, "utf-8") : "";
      reach.savedToDisk = onDisk.includes(marker);
      check("marker reached the vault file on disk", reach.savedToDisk, diskPath);
    }
  }
} catch (error) {
  check("lifecycle scenario completed", false, error instanceof Error ? error.message : String(error));
}

check("reach: opened a note", reach.openedNote, "no note editor ever mounted");
check("reach: typed into the note", reach.typed, "typing never dirtied the document");
check("reach: saved the note", reach.saved, "marker never read back clean");

try {
  if (reach.openedNote) await api.call("tab_close", { path: notePath });
} catch {
  // Cleanup only: the verdict above already stands.
}

const code = report("smoke.note-lifecycle", Date.now() - started);
const vaultPathKnown = Boolean(arg("vault") ?? getActiveDevInstance()?.vaultCopy);
const passed =
  code === 0 &&
  reach.openedNote &&
  reach.typed &&
  reach.saved &&
  (!vaultPathKnown || reach.savedToDisk);
const verdictPath = arg("verdict");
if (verdictPath) {
  mkdirSync(path.dirname(verdictPath), { recursive: true });
  writeFileSync(verdictPath, JSON.stringify({
    scenario: "smoke.note-lifecycle",
    pass: passed,
    reach,
    note: notePath,
    elapsedMs: Date.now() - started,
  }, null, 2) + "\n");
}
process.exitCode = passed ? 0 : 1;
