/**
 * Runtime probe for the insert menu (ADR-0141): placeholder, slash menu,
 * heading insert and the Esc latch, driven through real key events.
 * Screenshots land in /tmp/opencode.
 *
 *   bun run agent:run scripts/agent/scenarios/insert-probe.ts
 */
import { check, report } from "../checks";
import { session } from "../session";
import { captureElement } from "../screenshot";

const started = Date.now();
const api = await session();
const PATH = "_agent_fixtures/insert-probe.md";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ev = <T,>(expr: string) => api.cdp.evaluate<T>(expr);

async function key(text: string): Promise<void> {
  const code =
    text.length === 1
      ? `Key${text.toUpperCase()}`
      : text === "Enter"
        ? "Enter"
        : text === "Escape"
          ? "Escape"
          : text === "Backspace"
            ? "Backspace"
            : text;
  const vk =
    text === "Enter" ? 13 : text === "Escape" ? 27 : text === "Backspace" ? 8 : text.charCodeAt(0);
  for (const type of ["keyDown", "keyUp"] as const) {
    await api.cdp.send("Input.dispatchKeyEvent", {
      type,
      key: text,
      code,
      windowsVirtualKeyCode: vk,
      ...(type === "keyDown" && text.length === 1 ? { text } : {}),
    });
  }
}
async function type(text: string): Promise<void> {
  for (const ch of text) await key(ch);
}
const tooltip = () =>
  ev<string[]>(`[...document.querySelectorAll('.basalt-insert-menu [role="option"]')].map(li => (li.getAttribute('aria-label') ?? li.textContent ?? '').trim())`);
const tooltipOpen = () =>
  ev<string>(`document.querySelector('.basalt-insert-menu') ? 'open' : 'closed'`);

await api.call("vault_fixture", {
  action: "seed",
  preset: "custom",
  name: "insert-probe",
  content: "probe body\n\n\n\n\n",
});
await api.call("note_open", { path: PATH, mode: "tab" });
await sleep(600);
await api.call("editor_select", { line: 5, column: 1, focus: true });
await sleep(300);

// Placeholder on the focused empty line, gone once text exists.
const placeholder = await ev<string | null>(
  `document.querySelector('.cm-insert-placeholder')?.textContent ?? null`,
);
check("placeholder on focused empty line", placeholder === "Press / to insert blocks", String(placeholder));
if (placeholder) {
  const shot = await captureElement(api.cdp, ".cm-insert-placeholder", "/tmp/opencode/insert-placeholder.png", { margin: 16, scale: 2 });
  console.log(`placeholder shot ${shot.path} (${shot.bytes} B)`);
}

// Slash menu opens filtered and inserts a heading.
await type("/h1");
await sleep(500);
const labels = await tooltip();
check("slash menu filters to Heading 1", labels.some((l) => l.includes("Heading 1")), labels.join(" | "));
const placeholderAfterTyping = await ev<string | null>(
  `document.querySelector('.cm-insert-placeholder')?.textContent ?? null`,
);
check("placeholder hidden once the line has text", placeholderAfterTyping === null, String(placeholderAfterTyping));
await key("Enter");
await sleep(300);
const stateAfterHeading = await api.call<{ lines: number }>("editor_state", {});
// The app cache lags the editor until autosave; wait for a clean read.
let noteAfterHeading = "";
for (let attempt = 0; attempt < 20; attempt++) {
  const note = await api.call<{ content: string; dirty: boolean }>("read_note", { path: PATH });
  noteAfterHeading = note.content;
  if (!note.dirty && note.content.includes("# ")) break;
  await sleep(250);
}
check("heading inserted by slash pick", noteAfterHeading.includes("# "), noteAfterHeading.slice(0, 60));

// Esc latches: literal /table stays, menu closes and does not reopen.
await api.call("editor_select", { line: stateAfterHeading.lines, column: 1, focus: true });
await type("/table");
await sleep(500);
check("table offered", (await tooltip()).some((l) => l.includes("Table")), "table row");
await key("Escape");
await sleep(300);
check("Esc closes the menu", (await tooltipOpen()) === "closed", await tooltipOpen());
await type("x");
await sleep(400);
check("latched token stays literal and does not reopen", (await tooltipOpen()) === "closed", await tooltipOpen());

// Backspace past `/` closes and a fresh trigger works again.
for (let i = 0; i < 7; i++) await key("Backspace");
await sleep(200);
await type("/q");
await sleep(500);
check("fresh trigger after leaving the token", (await tooltipOpen()) === "open", await tooltipOpen());
await key("Escape");

await api.call("vault_fixture", { action: "cleanup", preset: "custom", name: "insert-probe" });
process.exitCode = report("insert.probe", Date.now() - started);
