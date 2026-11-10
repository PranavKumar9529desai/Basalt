/**
 * Dump computed styles from the running app for the parity fixture.
 *
 *   bun run dev                       # exposes CDP on 127.0.0.1:9222
 *   node parity/tools/dump-computed.mjs            # → parity/computed/basalt.json
 *   node parity/tools/dump-computed.mjs --check    # exit 1 if the app is not up
 *
 * Why this exists: tokens cover what a theme decides, not what the renderer
 * computes. Block heights, paddings that live in TypeScript theme objects, and
 * anything the CodeMirror view adds are only knowable from a live DOM.
 *
 * The fixture note must be the open note. Selectors are listed here so the dump
 * stays reviewable: add a selector, get a column.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const OUT = path.join(root, "parity/computed/basalt.json");
const CDP = process.env.BASALT_CDP ?? "http://127.0.0.1:9222";

/** editor surface → selector */
const SELECTORS = {
  editor: ".cm-editor",
  content: ".cm-content",
  line: ".cm-line",
  heading1: ".cm-line:has(.sat-syntax-heading1), .cm-line.cm-live-heading1",
  inlineCode: ".cm-live-inline-code",
  codeBlockLine: ".cm-live-code",
  codeBlockBegin: ".cm-live-code-begin",
  codeBlockEnd: ".cm-live-code-end",
  codeFlair: ".cm-code-flair",
  highlight: ".cm-live-highlight",
  blockquote: ".cm-live-blockquote",
  callout: ".callout",
  calloutTitle: ".callout-title",
  table: ".cm-table-block table, .cm-live-table",
  tableCell: ".cm-table-block th, .cm-table-block td",
  wikilink: ".cm-live-wikilink",
  listBullet: ".cm-live-list-bullet",
  taskCheckbox: ".cm-task-checkbox",
};

const PROPS = [
  "background-color",
  "color",
  "font-family",
  "font-size",
  "font-weight",
  "line-height",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "margin-top",
  "margin-bottom",
  "border-width",
  "border-color",
  "border-radius",
  "height",
  "position",
  "top",
  "right",
];

async function targets() {
  const res = await fetch(`${CDP}/json/list`).catch(() => null);
  if (!res?.ok) {
    console.error(
      `dump-computed: no CDP at ${CDP}.\n` +
        `  Start the app with \`bun run dev\` (the dev launcher passes --remote-debugging-port=9222).\n` +
        `  A second instance will not start: the app holds a single-instance lock, so restart instead.`,
    );
    process.exit(process.argv.includes("--check") ? 1 : 2);
  }
  const list = await res.json();
  const page = list.find(
    (t) => t.type === "page" && /basalt/i.test(t.title ?? ""),
  );
  if (!page) {
    console.error("dump-computed: no Basalt page target on the CDP endpoint.");
    process.exit(2);
  }
  return page;
}

const page = await targets();

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.onopen = resolve;
  ws.onerror = reject;
});

let id = 0;
const pending = new Map();
ws.onmessage = (event) => {
  const msg = JSON.parse(String(event.data));
  pending.get(msg.id)?.(msg);
  pending.delete(msg.id);
};
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const n = ++id;
    pending.set(n, resolve);
    ws.send(JSON.stringify({ id: n, method, params }));
  });

await send("Runtime.enable");

const expression = `(() => {
  const selectors = ${JSON.stringify(SELECTORS)};
  const props = ${JSON.stringify(PROPS)};
  const out = {};
  for (const [name, sel] of Object.entries(selectors)) {
    const el = document.querySelector(sel);
    if (!el) { out[name] = { present: false }; continue; }
    const cs = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const values = {};
    for (const p of props) values[p] = cs.getPropertyValue(p);
    out[name] = {
      present: true,
      rect: { h: Math.round(rect.height * 100) / 100, w: Math.round(rect.width * 100) / 100 },
      values,
    };
  }
  return { url: location.href, theme: document.documentElement.dataset.theme ?? null, surfaces: out };
})()`;

// The preview only decorates a window around the viewport, so a construct that
// is off-screen reports as absent. Walk the note and merge, so one dump covers
// every construct in the fixture.
const STEPS = process.argv.includes("--no-scroll")
  ? [null]
  : [0, 0.2, 0.4, 0.55, 0.7, 0.85, 1];

const merged = { url: null, theme: null, surfaces: {} };

for (const step of STEPS) {
  if (step !== null) {
    await send("Runtime.evaluate", {
      expression: `(() => { const s = document.querySelector(".cm-scroller"); if (!s) return false; s.scrollTop = ${step} * (s.scrollHeight - s.clientHeight); return true; })()`,
      returnByValue: true,
    });
    await new Promise((r) => setTimeout(r, 350));
  }
  const result = await send("Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  const page = result.result?.result?.value;
  if (!page) continue;
  merged.url ??= page.url;
  merged.theme ??= page.theme;
  for (const [name, surface] of Object.entries(page.surfaces)) {
    if (surface.present && !merged.surfaces[name]?.present) {
      merged.surfaces[name] = surface;
    } else if (!merged.surfaces[name]) {
      merged.surfaces[name] = surface;
    }
  }
}
ws.close();

const value = merged;
if (!value) {
  console.error(
    "dump-computed: evaluation returned nothing",
    JSON.stringify(result).slice(0, 400),
  );
  process.exit(2);
}

mkdirSync(path.dirname(OUT), { recursive: true });
writeFileSync(OUT, `${JSON.stringify(value, null, 2)}\n`);

const present = Object.entries(value.surfaces).filter(([, s]) => s.present);
console.log(
  `dump-computed: theme=${value.theme} · ${present.length}/${Object.keys(SELECTORS).length} surfaces found`,
);
const missing = Object.entries(value.surfaces).filter(([, s]) => !s.present);
if (missing.length > 0) {
  console.log(`  not in the open note: ${missing.map(([k]) => k).join(", ")}`);
}
console.log(`  → ${path.relative(root, OUT)}`);
