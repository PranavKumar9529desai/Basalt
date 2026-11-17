/**
 * Pin and delete a tag through the pane's own menu on a throwaway vault.
 * Proves the record round-trip, the pinned ordering, and the note rewrite.
 *
 *   bun run agent:run scripts/agent/scenarios/tag-pin-delete-shot.ts \
 *     [--tag alpha/two] [--note b.md]
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { arg } from "../args";
import { check, report } from "../checks";
import { session } from "../session";

const started = Date.now();
const api = await session();
const tag = arg("tag") || "alpha/two";
const note = arg("note") || "b.md";
const vault = arg("vault") || "/tmp/basalt-tag-smoke";
const notePath = path.join(vault, note);
const readNote = () => {
  try {
    return readFileSync(notePath, "utf8");
  } catch {
    return "";
  }
};

const sleep = (ms: number) => {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, ms);
  return promise;
};

interface Point {
  x: number;
  y: number;
}

const invoke = (channel: string, payload: Record<string, unknown> = {}) =>
  api.cdp
    .evaluate<string>(`(async () => {
    try { return JSON.stringify(await window.basalt.invoke(${JSON.stringify(channel)}, ${JSON.stringify(payload)})); }
    catch (error) { return JSON.stringify({ error: String(error) }); }
  })()`)
    .then((raw) => JSON.parse(raw) as unknown);

const isError = (value: unknown): value is { error: string } =>
  typeof value === "object" && value !== null && "error" in value;

async function pointOfTag(key: string): Promise<Point | null> {
  const raw = await api.cdp.evaluate<string | null>(`(() => {
    const el = document.querySelector('[role="treeitem"][data-tag-key=${JSON.stringify(key)}]')
      ?? [...document.querySelectorAll('[role="treeitem"][data-tag-key]')]
        .find((node) => node.getAttribute('data-tag-key') === ${JSON.stringify(key)});
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return JSON.stringify({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
  })()`);
  return raw === null ? null : (JSON.parse(raw) as Point);
}

async function rightClick(row: Point) {
  await api.cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: row.x, y: row.y });
  // The DOM event is what Radix listens to; CDP's right button does not raise it.
  await api.cdp.evaluate<void>(`(() => {
    const el = [...document.querySelectorAll('[role="treeitem"][data-tag-key]')]
      .find((node) => node.getAttribute('data-tag-key') === ${JSON.stringify(tag)});
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true, cancelable: true, button: 2,
      clientX: r.x + r.width / 2, clientY: r.y + r.height / 2,
    }));
  })()`);
  await sleep(250);
}

async function clickMenuLabel(label: string) {
  const raw = await api.cdp.evaluate<string | null>(`(() => {
    const el = [...document.querySelectorAll('[role="menuitem"]')]
      .find((node) => (node.textContent ?? '').includes(${JSON.stringify(label)}));
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return JSON.stringify({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
  })()`);
  if (raw === null) throw new Error(`menu item ${label} missing`);
  const point = JSON.parse(raw) as Point;
  await api.cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: point.x, y: point.y });
  for (const type of ["mousePressed", "mouseReleased"]) {
    await api.cdp.send("Input.dispatchMouseEvent", {
      type, x: point.x, y: point.y, button: "left", clickCount: 1,
    });
  }
  await sleep(300);
}

const openPane = async () => {
  if ((await pointOfTag(tag)) !== null) return;
  const anyRows = await api.cdp.evaluate<number>(
    `document.querySelectorAll('[role="treeitem"][data-tag-key]').length`,
  );
  // A dock restored at boot can hold counts fetched before the cache lane
  // finished; close and reopen to remount and refetch.
  if (anyRows > 0) {
    await api.call("frame_probe", { surface: "app", action: "press:dock:open-tags", ms: 400 });
    await sleep(250);
  }
  await api.call("frame_probe", { surface: "app", action: "press:dock:open-tags", ms: 700 });
  await sleep(400);
};

const childOrder = () =>
  api.cdp.evaluate<string>(`JSON.stringify(
    [...document.querySelectorAll('[role="treeitem"][data-tag-key]')]
      .map((node) => node.getAttribute('data-tag-key'))
      .filter((key) => key === 'alpha/one' || key === 'alpha/two'),
  )`).then((raw) => JSON.parse(raw) as string[]);

const hasMenuItem = (label: string) =>
  api.cdp.evaluate<boolean>(`[...document.querySelectorAll('[role="menuitem"]')]
    .some((node) => (node.textContent ?? '').includes(${JSON.stringify(label)}))`);

await openPane();
const row = await pointOfTag(tag);
if (row === null) {
  const keys = await api.cdp.evaluate<string>(
    `JSON.stringify([...document.querySelectorAll('[role="treeitem"][data-tag-key]')].map((el) => el.getAttribute('data-tag-key')))`,
  );
  throw new Error(`no row for ${tag}; visible keys ${keys}`);
}

// Previous runs may have left the tag pinned; normalize before asserting order.
await rightClick(row);
if (await hasMenuItem("Unpin Tag")) {
  await clickMenuLabel("Unpin Tag");
  await sleep(250);
} else {
  for (const type of ["keyDown", "keyUp"]) {
    await api.cdp.send("Input.dispatchKeyEvent", {
      type,
      key: "Escape",
      code: "Escape",
      windowsVirtualKeyCode: 27,
    });
  }
  await sleep(150);
}
check("children sorted alphabetically before pin", JSON.stringify(await childOrder()) === JSON.stringify(["alpha/one", "alpha/two"]), JSON.stringify(await childOrder()));

// Pin
await rightClick(row);
await clickMenuLabel("Pin Tag");
const pinnedValue = await invoke("get_tag_records");
const pinnedRows = Array.isArray(pinnedValue)
  ? (pinnedValue as Array<{ key: string; pinned?: boolean }>)
  : [];
check(
  "pin persisted",
  !isError(pinnedValue) && pinnedRows.some((r) => r.key === tag && r.pinned === true),
  JSON.stringify(pinnedValue),
);
check("pinned row moved first", (await childOrder())[0] === tag, JSON.stringify(await childOrder()));

// Delete
const beforeText = readNote();
check("note still carries the tag", beforeText.includes(tag), beforeText);
await rightClick(row);
await clickMenuLabel("Delete Tag");
await api.cdp.evaluate<void>(`(() => {
  const button = [...document.querySelectorAll('[role="dialog"] button')]
    .find((node) => (node.textContent ?? '').includes('Delete'));
  button?.click();
})()`);
await sleep(250);
let afterText = readNote();
for (let attempt = 0; attempt < 20; attempt += 1) {
  afterText = readNote();
  if (afterText.includes(tag) === false) break;
  await sleep(250);
}
check(
  "delete rewrote the note",
  afterText.includes(tag) === false,
  JSON.stringify(afterText),
);
check(
  "emptied frontmatter list stays valid",
  afterText.includes("tags: []"),
  JSON.stringify(afterText),
);
let counts: Array<{ tag: string }> = [];
for (let attempt = 0; attempt < 20; attempt += 1) {
  const countsValue = await invoke("get_tag_counts");
  counts = Array.isArray(countsValue)
    ? (countsValue as Array<{ tag: string }>)
    : [];
  if (!counts.some((row) => row.tag === tag)) break;
  await sleep(250);
}
check(
  "deleted key left the index",
  !counts.some((row) => row.tag === tag),
  JSON.stringify(counts),
);

// Clean the record the deleted tag left behind.
await invoke("set_tag_record", { key: tag, pinned: false });

process.exitCode = report("tag-pin-delete.shot", Date.now() - started);
