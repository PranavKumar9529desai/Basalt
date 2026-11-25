/**
 * Color a tag through the pane's own context menu, assert the injected
 * stylesheet reached the page, capture the pane, then clear the color again.
 *
 *   bun run agent:run scripts/agent/scenarios/tag-color-shot.ts [--out /tmp/tag-color.png]
 */
import { arg } from "../args";
import { check, report } from "../checks";
import { resolveArtifactPath } from "../instance";
import { captureElement } from "../screenshot";
import { session } from "../session";

const started = Date.now();
const api = await session();
const out = arg("out") || resolveArtifactPath("tag-color.png");

const sleep = (ms: number) => {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, ms);
  return promise;
};

interface Point {
  x: number;
  y: number;
}

/** Center of the first element matching `selector` whose text contains `text`. */
async function pointOf(selector: string, text = ""): Promise<Point | null> {
  const raw = await api.cdp.evaluate<string | null>(`(() => {
    const el = [...document.querySelectorAll(${JSON.stringify(selector)})]
      .find((node) => (node.textContent ?? "").includes(${JSON.stringify(text)}));
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return JSON.stringify({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
  })()`);
  return raw === null ? null : (JSON.parse(raw) as Point);
}

async function move(point: Point) {
  await api.cdp.send("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x: point.x,
    y: point.y,
  });
  await sleep(180);
}

async function click(point: Point, button: "left" | "right" = "left") {
  await move(point);
  for (const type of ["mousePressed", "mouseReleased"]) {
    await api.cdp.send("Input.dispatchMouseEvent", {
      type,
      x: point.x,
      y: point.y,
      button,
      clickCount: 1,
    });
  }
  await sleep(250);
}

const taggedRow = '[role="treeitem"][data-tag-key]';
const styleHas = (tag: string) =>
  api.cdp.evaluate<boolean>(
    `[...document.querySelectorAll('style')].some((el) => (el.textContent ?? '').includes('[data-tag-key="${tag}"]'))`,
  );

if ((await pointOf(taggedRow)) === null) {
  await api.call("frame_probe", { surface: "app", action: "press:dock:open-tags", ms: 700 });
  await sleep(350);
}
const row = await pointOf(taggedRow);
if (row === null) throw new Error("no tag row");
const tag = await api.cdp.evaluate<string | null>(`(() => {
  const el = document.querySelector(${JSON.stringify(taggedRow)});
  return el ? el.getAttribute('data-tag-key') : null;
})()`);
if (!tag) throw new Error("tag row has no key");

const openColorSubmenu = async () => {
  await click(row, "right");
  if ((await pointOf('[role="menu"]')) === null) {
    // CDP's synthetic right button does not always raise `contextmenu` for a
    // React handler; dispatch the DOM event the trigger actually listens to.
    await api.cdp.evaluate<void>(`(() => {
      const el = document.querySelector(${JSON.stringify(taggedRow)});
      const r = el.getBoundingClientRect();
      el.dispatchEvent(new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        button: 2,
        clientX: r.x + r.width / 2,
        clientY: r.y + r.height / 2,
      }));
    })()`);
    await sleep(250);
  }
  const trigger = await pointOf('[role="menuitem"][aria-haspopup="menu"]', "Tag Color");
  if (trigger === null) throw new Error("Tag Color submenu missing");
  await move(trigger);
};

await openColorSubmenu();
const blue = await pointOf('[role="menuitem"]', "Blue");
if (blue === null) throw new Error("Blue swatch missing");
await click(blue);
check("color rule injected", await styleHas(tag), tag);

const shot = await captureElement(api.cdp, "body", out, { margin: 0, scale: 1 });
check("pane captured", shot.bytes > 10_000, JSON.stringify(shot.clip));
console.log(`wrote ${shot.path} (${shot.bytes} B, tag ${tag})`);

await openColorSubmenu();
const clear = await pointOf('[role="menuitem"]', "Clear color");
if (clear === null) throw new Error("Clear color item missing");
await click(clear);
check("color rule removed", !(await styleHas(tag)), tag);

process.exitCode = report("tag-color.shot", Date.now() - started);
