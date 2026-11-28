/**
 * Final still of the editor after the performance work.
 *
 *   bun run agent:run scripts/agent/scenarios/editor-perf-shot.ts --out /tmp/opencode/editor-perf-final.png
 */
import { arg } from "../args";
import { check, report } from "../checks";
import { captureElement } from "../screenshot";
import { session } from "../session";

const started = Date.now();
const out = arg("out", "/tmp/opencode/editor-perf-final.png")!;
const api = await session();

const editor = await api.call("editor_state");
check("editor is mounted before capture", editor.hasEditor === true, JSON.stringify(editor));

const shot = await captureElement(api.cdp, ".cm-editor", out, { scale: 2 });
check("final screenshot captured", shot.bytes > 0, `${out} (${shot.bytes} bytes)`);

process.exitCode = report("editor.perf-shot", Date.now() - started);
