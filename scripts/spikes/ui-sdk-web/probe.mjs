import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { JSDOM } from "jsdom";
import { build } from "esbuild";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});
const win = dom.window;
const skip = new Set([
  "window",
  "self",
  "globalThis",
  "top",
  "parent",
  "frames",
  "console",
  "process",
  "global",
]);
for (const key of Object.getOwnPropertyNames(win)) {
  if (skip.has(key)) continue;
  const copied =
    /^[A-Z]/.test(key) ||
    [
      "document",
      "navigator",
      "location",
      "history",
      "customElements",
      "getComputedStyle",
      "requestAnimationFrame",
      "cancelAnimationFrame",
      "matchMedia",
      "Event",
      "Node",
    ].includes(key);
  if (!copied) continue;
  try {
    Object.defineProperty(globalThis, key, {
      value: win[key],
      configurable: true,
      writable: true,
    });
  } catch {}
}
Object.defineProperty(globalThis, "window", { value: win, configurable: true });
Object.defineProperty(globalThis, "self", { value: win, configurable: true });

const jsdomHadCssEscape = typeof win.CSS?.escape === "function";
if (!jsdomHadCssEscape) {
  const CSS = {
    escape(value) {
      return String(value).replace(/[^a-zA-Z0-9_-]/g, (char) => `\\${char}`);
    },
  };
  Object.defineProperty(globalThis, "CSS", {
    value: CSS,
    configurable: true,
    writable: true,
  });
}

const packageVersion = (name) =>
  JSON.parse(
    readFileSync(
      new URL(`./node_modules/${name}/package.json`, import.meta.url),
      "utf8",
    ),
  ).version;
const coreVersion = packageVersion("@ui-sdk/core");
const webVersion = packageVersion("@ui-sdk/web");
assert.equal(coreVersion, "0.1.0-beta.24");
assert.equal(webVersion, "0.1.0-beta.24");

const tick = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

const { createAgent } = await import("@ui-sdk/web/agent");
await import("@ui-sdk/web/toggle");
const { toggle: togglePrimitive } = await import("@ui-sdk/core/toggle");
const { attrs, ref, subscribe, takeOwnId } = await import(
  "@ui-sdk/core/renderer"
);

const agent = createAgent({ allow: () => true });

function entryFor(label, { offPage = false } = {}) {
  return agent
    .snapshot()
    .filter(
      (entry) =>
        entry.label === label && Boolean(entry.offPage ?? false) === offPage,
    );
}

function shapeOf(entry) {
  return {
    component: entry.component,
    label: entry.label,
    pressed: entry.pressed,
    actions: [...entry.actions],
  };
}

const summary = {
  versions: { core: coreVersion, web: webVersion },
  jsdom: { cssEscapeMissing: !jsdomHadCssEscape },
  web: {},
  core: {},
  bundle: {},
};

// --- official @ui-sdk/web adapter: shell toggle "Pin sidebar" ---
const webRoot = document.createElement("div");
document.body.appendChild(webRoot);
webRoot.innerHTML =
  '<ui-toggle><button aria-label="Pin sidebar">Pin sidebar</button></ui-toggle>';
const toggleHost = webRoot.querySelector("ui-toggle");
const toggleButton = webRoot.querySelector("button");
await tick();

const webEvents = [];
toggleHost.addEventListener("pressedchange", (event) => {
  webEvents.push({
    value: event.detail.value,
    reason: event.detail.reason,
    source: event.detail.source,
  });
});

const initialWeb = entryFor("Pin sidebar");
assert.equal(initialWeb.length, 1);
assert.deepEqual(shapeOf(initialWeb[0]), {
  component: "toggle",
  label: "Pin sidebar",
  pressed: false,
  actions: ["setPressed"],
});
assert.equal(toggleButton.tagName, "BUTTON");
assert.equal(toggleButton.getAttribute("type"), "button");
assert.equal(toggleButton.getAttribute("aria-label"), "Pin sidebar");
assert.equal(toggleButton.getAttribute("aria-pressed"), "false");
assert.equal(toggleButton.getAttribute("data-slot"), "toggle");
assert.equal(toggleButton.hasAttribute("data-pressed"), false);
assert.deepEqual(
  (await agent.query({ kind: "toggle", text: "Pin" })).map((entry) => entry.label),
  ["Pin sidebar"],
);

const webAct = await agent.act({
  steps: [{ ref: "Pin sidebar", action: "setPressed", args: [true] }],
});
assert.equal(webAct.ok, true);
assert.equal(toggleHost.pressed, true);
assert.equal(toggleButton.getAttribute("aria-pressed"), "true");
assert.equal(toggleButton.hasAttribute("data-pressed"), true);
assert.deepEqual(webEvents.at(-1), {
  value: true,
  reason: "imperative",
  source: "agent",
});
assert.equal(entryFor("Pin sidebar")[0].pressed, true);

const eventsBeforeProperty = webEvents.length;
toggleHost.pressed = false;
await tick();
assert.equal(toggleHost.pressed, false);
assert.equal(toggleButton.getAttribute("aria-pressed"), "false");
assert.equal(toggleButton.hasAttribute("data-pressed"), false);
assert.equal(entryFor("Pin sidebar")[0].pressed, false);
assert.equal(webEvents.length, eventsBeforeProperty);

toggleHost.setAttribute("pressed", "true");
await tick();
assert.equal(toggleHost.pressed, true);
assert.equal(toggleButton.getAttribute("aria-pressed"), "true");
assert.equal(entryFor("Pin sidebar")[0].pressed, true);
toggleHost.setAttribute("pressed", "false");
await tick();
assert.equal(toggleHost.pressed, false);
assert.equal(toggleButton.getAttribute("aria-pressed"), "false");

toggleHost.setAttribute("pressed", "true");
await tick();
await agent.act({
  steps: [{ ref: "Pin sidebar", action: "setPressed", args: [false] }],
});
assert.equal(toggleHost.getAttribute("pressed"), "true");
assert.equal(toggleHost.pressed, false);
assert.equal(toggleHost.getAttribute("pressed"), "true");

toggleHost.pressed = false;
await tick();
toggleButton.focus();
assert.equal(document.activeElement, toggleButton);
const spaceDown = new KeyboardEvent("keydown", {
  key: " ",
  code: "Space",
  bubbles: true,
  cancelable: true,
});
toggleButton.dispatchEvent(spaceDown);
assert.equal(spaceDown.defaultPrevented, false);
toggleButton.dispatchEvent(
  new KeyboardEvent("keyup", {
    key: " ",
    code: "Space",
    bubbles: true,
    cancelable: true,
  }),
);
toggleButton.click();
await tick();
assert.equal(toggleHost.pressed, true);
assert.equal(toggleButton.getAttribute("aria-pressed"), "true");
assert.equal(toggleButton.hasAttribute("data-pressed"), true);
assert.equal(webEvents.at(-1).reason, "press");

toggleHost.disabled = true;
await tick();
assert.equal(toggleButton.disabled, true);
assert.equal(toggleButton.hasAttribute("data-disabled"), true);
assert.deepEqual(entryFor("Pin sidebar")[0].actions, []);
assert.equal(entryFor("Pin sidebar")[0].disabled, true);
toggleHost.disabled = false;
await tick();
assert.equal(toggleButton.disabled, false);
assert.deepEqual(entryFor("Pin sidebar")[0].actions, ["setPressed"]);

toggleHost.disabled = true;
toggleHost.setAttribute("focusable-when-disabled", "");
await tick();
assert.equal(toggleButton.disabled, false);
assert.equal(toggleButton.getAttribute("aria-disabled"), "true");
assert.deepEqual(entryFor("Pin sidebar")[0].actions, []);
toggleHost.disabled = false;
toggleHost.removeAttribute("focusable-when-disabled");
await tick();

const cancelChange = (event) => {
  event.preventDefault();
};
toggleHost.addEventListener("pressedchange", cancelChange);
const eventsBeforeCancel = webEvents.length;
toggleButton.click();
await tick();
assert.equal(toggleHost.pressed, true);
assert.equal(webEvents.length, eventsBeforeCancel + 1);
assert.equal(webEvents.at(-1).value, false);
assert.equal(webEvents.at(-1).reason, "press");
toggleHost.removeEventListener("pressedchange", cancelChange);

const webRoot2 = document.createElement("div");
document.body.appendChild(webRoot2);
const webApiBeforeMove = toggleHost.api;
webRoot2.appendChild(toggleHost);
await tick();
assert.equal(toggleHost.pressed, true);
assert.equal(toggleHost.api, webApiBeforeMove);
assert.equal(entryFor("Pin sidebar").length, 1);
assert.equal(entryFor("Pin sidebar")[0].pressed, true);

const refBeforeLeave = entryFor("Pin sidebar")[0].ref;
toggleHost.remove();
await tick();
assert.equal(entryFor("Pin sidebar").length, 0);
const offPageWeb = entryFor("Pin sidebar", { offPage: true });
assert.equal(offPageWeb.length, 1);
assert.equal(offPageWeb[0].ref, refBeforeLeave);
assert.deepEqual(offPageWeb[0].actions, []);
const offPageAct = await agent.act({
  steps: [{ ref: refBeforeLeave, action: "setPressed", args: [true] }],
});
assert.equal(offPageAct.ok, false);

toggleHost.pressed = false;
webRoot2.appendChild(toggleHost);
await tick();
const reconnected = entryFor("Pin sidebar");
assert.equal(reconnected.length, 1);
assert.equal(reconnected[0].ref, refBeforeLeave);
assert.equal(reconnected[0].pressed, false);
assert.deepEqual(reconnected[0].actions, ["setPressed"]);
assert.equal(entryFor("Pin sidebar", { offPage: true }).length, 0);
assert.notEqual(toggleHost.api, webApiBeforeMove);
const eventsBeforeReconnectClick = webEvents.length;
toggleButton.click();
await tick();
assert.equal(webEvents.length, eventsBeforeReconnectClick + 1);
assert.equal(toggleHost.pressed, true);
summary.web = {
  ...summary.web,
  agentParity: true,
  dynamicUpdate: true,
  accessibility: true,
  cleanup: true,
  reparentPreservesState: true,
  reconnectPreservesState: true,
  reconnectRecreatesController: true,
  attributeStaleAfterAgentAct: true,
};
webRoot2.remove();
webRoot.remove();

// --- pinned @ui-sdk/core renderer seam fixture (same shape as vanilla-primitive) ---
const coreRoot = document.createElement("div");
document.body.appendChild(coreRoot);
const coreButton = document.createElement("button");
coreButton.id = "core-pin";
coreButton.textContent = "Core pin";
coreButton.setAttribute("aria-label", "Core pin");
coreRoot.appendChild(coreButton);

let corePressed = false;
const coreEvents = [];
let coreInstance;
const coreOptions = (pressed) => ({
  id: "core-pin",
  pressed,
  onPressedChange: (nextPressed, details) => {
    corePressed = nextPressed;
    coreEvents.push({
      value: nextPressed,
      reason: details.reason,
      source: details.source,
    });
    coreInstance.setOptions(coreOptions(nextPressed));
  },
});
coreInstance = togglePrimitive(coreOptions(corePressed));
const corePart = coreInstance.part("root", {});
takeOwnId(corePart, "core-pin");
let previousAttrs = new Set();
const syncCore = () => {
  const next = attrs(corePart, {}, coreInstance.get());
  const keys = new Set([...previousAttrs, ...Object.keys(next)]);
  for (const name of keys) {
    const value = next[name];
    if (value === undefined) coreButton.removeAttribute(name);
    else coreButton.setAttribute(name, String(value));
  }
  previousAttrs = new Set(Object.keys(next));
};
const unsubscribeCore = subscribe(corePart, syncCore);
syncCore();
const bindCore = ref(corePart, { by: "core" });
bindCore(coreButton);
await tick();

const initialCore = entryFor("Core pin");
assert.equal(initialCore.length, 1);
assert.deepEqual(shapeOf(initialCore[0]), {
  component: "toggle",
  label: "Core pin",
  pressed: false,
  actions: ["setPressed"],
});
assert.equal(coreButton.tagName, "BUTTON");
assert.equal(coreButton.getAttribute("type"), "button");
assert.equal(coreButton.getAttribute("aria-label"), "Core pin");
assert.equal(coreButton.getAttribute("aria-pressed"), "false");
assert.equal(coreButton.getAttribute("data-slot"), "toggle");
assert.equal(coreButton.hasAttribute("data-pressed"), false);
const parityShape = (entry) => ({
  component: entry.component,
  pressed: entry.pressed,
  actions: [...entry.actions],
});
assert.deepEqual(parityShape(initialCore[0]), parityShape(initialWeb[0]));

const coreAct = await agent.act({
  steps: [{ ref: "Core pin", action: "setPressed", args: [true] }],
});
assert.equal(coreAct.ok, true);
assert.equal(corePressed, true);
assert.equal(coreButton.getAttribute("aria-pressed"), "true");
assert.equal(coreButton.hasAttribute("data-pressed"), true);
assert.deepEqual(coreEvents.at(-1), {
  value: true,
  reason: "imperative",
  source: "agent",
});
assert.equal(entryFor("Core pin")[0].pressed, true);

corePressed = false;
coreInstance.setOptions(coreOptions(false));
syncCore();
await tick();
assert.equal(coreButton.getAttribute("aria-pressed"), "false");
assert.equal(coreButton.hasAttribute("data-pressed"), false);
assert.equal(entryFor("Core pin")[0].pressed, false);

coreButton.focus();
assert.equal(document.activeElement, coreButton);
coreButton.dispatchEvent(
  new KeyboardEvent("keydown", {
    key: " ",
    code: "Space",
    bubbles: true,
    cancelable: true,
  }),
);
coreButton.dispatchEvent(
  new KeyboardEvent("keyup", {
    key: " ",
    code: "Space",
    bubbles: true,
    cancelable: true,
  }),
);
coreButton.click();
await tick();
assert.equal(corePressed, true);
assert.equal(coreButton.getAttribute("aria-pressed"), "true");
assert.equal(coreButton.hasAttribute("data-pressed"), true);
assert.equal(coreEvents.at(-1).reason, "press");

const coreRoot2 = document.createElement("div");
document.body.appendChild(coreRoot2);
coreRoot2.appendChild(coreButton);
await tick();
assert.equal(corePressed, true);
assert.equal(coreButton.getAttribute("aria-pressed"), "true");

unsubscribeCore();
bindCore(null);
coreInstance.destroy();
coreButton.remove();
await tick();
assert.equal(entryFor("Core pin").length, 0);
const offPageCore = entryFor("Core pin", { offPage: true });
assert.equal(offPageCore.length, 1);
assert.deepEqual(offPageCore[0].actions, []);
const offPageCoreAct = await agent.act({
  steps: [{ ref: offPageCore[0].ref, action: "setPressed", args: [true] }],
});
assert.equal(offPageCoreAct.ok, false);
summary.core = {
  agentParity: true,
  dynamicUpdate: true,
  accessibility: true,
  cleanup: true,
  reparentPreservesState: true,
};
coreRoot2.remove();
coreRoot.remove();

// --- authored attributes stay on the host; the inner button owns the toggle ---
const authoredRoot = document.createElement("div");
document.body.appendChild(authoredRoot);
authoredRoot.innerHTML =
  '<ui-toggle class="host-class" aria-label="Host label"><button class="inner-class">Inner label</button></ui-toggle>';
const authoredHost = authoredRoot.querySelector("ui-toggle");
const authoredButton = authoredRoot.querySelector("button");
await tick();
assert.equal(authoredHost.getAttribute("aria-label"), "Host label");
assert.equal(authoredHost.className, "host-class");
assert.equal(authoredButton.getAttribute("aria-label"), null);
assert.equal(authoredButton.className, "inner-class");
assert.equal(entryFor("Inner label").length, 1);
summary.web.authoredAttributesStayOnHost = true;
authoredHost.remove();
await tick();
authoredRoot.remove();

// --- bundle cost: one toggle through each path ---
const webEntry = 'import "@ui-sdk/web/toggle";';
const coreEntry = `
import { toggle } from "@ui-sdk/core/toggle";
import { attrs, ref, subscribe, takeOwnId } from "@ui-sdk/core/renderer";
const el = document.createElement("button");
const inst = toggle({ id: "toggle", pressed: false, onPressedChange() {} });
const part = inst.part("root", {});
takeOwnId(part, "toggle");
const sync = () => {
  const next = attrs(part, {}, inst.get());
  for (const [name, value] of Object.entries(next)) {
    if (value === undefined) el.removeAttribute(name);
    else el.setAttribute(name, String(value));
  }
};
subscribe(part, sync);
sync();
const bind = ref(part, { by: "core" });
bind(el);
`;
async function measure(contents, name) {
  const result = await build({
    stdin: {
      contents,
      resolveDir: import.meta.dirname,
      sourcefile: `entry-${name}.js`,
      loader: "js",
    },
    bundle: true,
    minify: true,
    format: "esm",
    platform: "browser",
    write: false,
    legalComments: "none",
  });
  const bytes = result.outputFiles[0].contents;
  return { min: bytes.length, gzip: gzipSync(bytes, { level: 9 }).length };
}
const webBundle = await measure(webEntry, "web");
const coreBundle = await measure(coreEntry, "core");
assert.ok(webBundle.min > coreBundle.min);
assert.ok(webBundle.gzip > coreBundle.gzip * 1.5);
summary.bundle = {
  web: webBundle,
  core: coreBundle,
  deltaGzip: webBundle.gzip - coreBundle.gzip,
  gzipRatio: Number((webBundle.gzip / coreBundle.gzip).toFixed(2)),
};

console.log(JSON.stringify(summary, null, 2));
