/**
 * Capture the editor context menu as rendered — the shape, the icons, and which
 * rows appear — without a pointer.
 *
 * The menu is opened by the `context_menu_open` tool, which reuses the editor's
 * own `contextmenu` handler, then closed again with a protocol Escape so the
 * app is left as it was found.
 *
 *   bun run agent:run scripts/agent/scenarios/context-menu-shot.ts \
 *     [--note path.md] [--out /tmp/context-menu.png]
 */
import { arg } from "../args";
import { check, report } from "../checks";
import { resolveArtifactPath } from "../instance";
import { captureElement } from "../screenshot";
import { session } from "../session";

const started = Date.now();
const api = await session();

const out = arg("out") || resolveArtifactPath("context-menu.png");
const note = arg("note") || undefined;

const opened = await api.call<{
  path: string;
  selection: { text: string };
  handled: boolean;
  point: { x: number; y: number };
}>("context_menu_open", { path: note, selectWord: true });
check("menu opened through the editor handler", opened.handled, JSON.stringify(opened));
check(
  "menu opened with a word selected",
  opened.selection.text.length > 0,
  JSON.stringify(opened.selection),
);

const rows = await api.cdp.evaluate<string>(`JSON.stringify(
  [...document.querySelectorAll('[role="menu"] [role="menuitem"]')]
    .map((el) => (el.textContent ?? "").trim())
    .filter(Boolean),
)`);
const items = JSON.parse(rows) as string[];
check("Select All row present", items.includes("Select All"), items.join(" | "));
check("Clear formatting row present", items.includes("Clear formatting"), items.join(" | "));

const shot = await captureElement(api.cdp, '[role="menu"]', out, { margin: 12, scale: 2 });
check("menu captured", shot.bytes > 1_000, JSON.stringify(shot.clip));
console.log(`wrote ${shot.path} (${shot.bytes} B, ${items.length} rows)`);

// Radix closes its menus on Escape; leave no menu hanging over the user's note.
for (const type of ["keyDown", "keyUp"]) {
  await api.cdp.send("Input.dispatchKeyEvent", {
    type,
    key: "Escape",
    code: "Escape",
    windowsVirtualKeyCode: 27,
  });
}
const after = await api.cdp.evaluate<string | null>(
  `(() => { const menu = document.querySelector('[role="menu"]'); return menu ? "open" : "closed"; })()`,
);
check("menu closed after capture", after === "closed", String(after));

process.exitCode = report("context-menu.shot", Date.now() - started);
