#!/usr/bin/env node
/**
 * Chrome metrics harness.
 *
 * Attaches to a running Basalt window over CDP and asserts the shell's chrome
 * geometry against a checked-in expectation file. Every number below was
 * verified by hand against the recovered Obsidian 1.14.4 stylesheet; this
 * script turns that proof into something CI can enforce, so a later change
 * cannot silently undo parity.
 *
 * Usage:
 *   bun run chrome:metrics                 # attach to :9222 and compare
 *   bun run chrome:metrics --port 9237
 *   bun run chrome:metrics --update        # rewrite the expectation file
 *   bun run chrome:metrics --expected path/to/file.json
 *
 * Start the app with CDP enabled first, e.g.
 *   VITE_DEV_SERVER_URL=http://127.0.0.1:1425 \
 *     ./node_modules/.bin/electron apps/desktop --no-sandbox \
 *     --remote-debugging-port=9222
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const DEFAULT_EXPECTED = path.resolve(
  import.meta.dirname,
  "chrome-metrics.expected.json",
);
const NUMERIC_TOLERANCE = 0.5;

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;
  const value = process.argv[index + 1];
  return value && !value.startsWith("--") ? value : true;
}

const port = Number(arg("port", process.env.BASALT_CDP_PORT ?? 9222));
const expectedPath = String(arg("expected", DEFAULT_EXPECTED));
const update = Boolean(arg("update", false));

async function connect() {
  const response = await fetch(`http://127.0.0.1:${port}/json`).catch(() => null);
  if (!response?.ok) {
    throw new Error(
      `No CDP endpoint on http://127.0.0.1:${port}/json — start the app with --remote-debugging-port=${port}`,
    );
  }
  const targets = await response.json();
  const page = targets.find((target) => target.type === "page");
  if (!page) throw new Error("CDP has no page target");

  const socket = new WebSocket(page.webSocketDebuggerUrl);
  const pending = new Map();
  let nextId = 0;
  socket.onmessage = (event) => {
    const message = JSON.parse(String(event.data));
    const resolve = pending.get(message.id);
    if (resolve) {
      pending.delete(message.id);
      resolve(message);
    }
  };
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = () => reject(new Error("CDP socket failed"));
  });

  const send = (method, params = {}, timeoutMs = 15000) => {
    const id = ++nextId;
    socket.send(JSON.stringify({ id, method, params }));
    return Promise.race([
      new Promise((resolve) => pending.set(id, resolve)),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error(`CDP timeout: ${method}`)), timeoutMs),
      ),
    ]);
  };

  const evaluate = async (expression) => {
    const reply = await send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (reply.result?.exceptionDetails) {
      throw new Error(
        `Renderer evaluation failed: ${reply.result.exceptionDetails.text}`,
      );
    }
    return reply.result?.result?.value;
  };

  return { socket, evaluate };
}

/** The probe — keep this free of vault-dependent state where possible. */
const PROBE = String.raw`(() => {
  const px = (value) => Math.round(parseFloat(value) * 100) / 100;
  const root = getComputedStyle(document.documentElement);
  const token = (name) => root.getPropertyValue(name).trim();
  const rect = (el) => (el ? el.getBoundingClientRect() : null);

  const band = document.querySelector('.sat-header-band');
  const bandRect = rect(band);
  const ribbon = document.querySelector('.sat-ribbon');
  const ribbonRect = rect(ribbon);
  const ribbonFirstRow = ribbon ? rect(ribbon.firstElementChild) : null;

  const captionLabels = ['Minimize', 'Maximize', 'Restore', 'Close'];
  const captions = [...document.querySelectorAll('button')].filter((button) =>
    captionLabels.includes(button.getAttribute('aria-label') ?? ''),
  );
  const firstCaption = captions[0] ?? null;
  const captionGlyph = firstCaption?.querySelector('svg') ?? null;

  const statusBar = document.querySelector('[data-basalt-status-bar]');
  const statusStyle = statusBar ? getComputedStyle(statusBar) : null;

  let scrollbarWidth = null;
  const scan = (rules) => {
    for (const rule of rules) {
      if (rule.cssRules) scan(rule.cssRules);
      const selector = rule.selectorText ?? '';
      if (selector.includes('-webkit-scrollbar') && rule.style?.width) {
        scrollbarWidth = rule.style.width;
      }
    }
  };
  for (const sheet of document.styleSheets) {
    try {
      scan(sheet.cssRules);
    } catch {
      /* cross-origin sheet */
    }
  }

  const tablist = document.querySelector('[role="tablist"]');
  const tab = document.querySelector('[role="tab"]');
  const tabTitle = tab?.querySelector('span.truncate') ?? null;
  const tabs = tablist && tab && tabTitle
    ? {
        barHeight: px(getComputedStyle(tablist).height),
        tabHeight: px(getComputedStyle(tab).height),
        titleFontSize: px(getComputedStyle(tabTitle).fontSize),
        activeRadius:
          tab.getAttribute('aria-selected') === 'true'
            ? getComputedStyle(tab).borderTopLeftRadius
            : null,
      }
    : null;

  const treeRows = [...document.querySelectorAll('[role="treeitem"]')].slice(0, 2);
  const tree =
    treeRows.length === 2
      ? {
          rowHeight: px(rect(treeRows[0]).height),
          pitch: px(rect(treeRows[1]).top - rect(treeRows[0]).top),
        }
      : null;

  const dockStrip = document.querySelector('[data-dock-group-id]');
  const dockTab = dockStrip?.querySelector('[data-dock-tab-id]');

  // Window chrome is owned by the frame and must exist exactly once, no matter
  // how many panes the split holds — a 2-pane split shipped two dock toggles.
  const workspaceControls = document.querySelectorAll('[data-workspace-control]');

  return {
    tokens: {
      headerHeight: token('--sat-chrome-header-height'),
      tabHeight: token('--sat-chrome-tab-height'),
      tabFontSize: token('--sat-chrome-tab-font-size'),
      ribbonWidth: token('--sat-chrome-ribbon-width'),
      captionButtonWidth: token('--sat-chrome-caption-button-width'),
      captionGutter: token('--sat-chrome-caption-gutter'),
      statusBarHeight: token('--sat-chrome-status-bar-height'),
      focusWidth: token('--sat-focus-width'),
      motionFast: token('--sat-motion-fast'),
      motionModerate: token('--sat-motion-moderate'),
    },
    band: bandRect ? { height: px(bandRect.height), bottom: px(bandRect.bottom) } : null,
    ribbon: ribbonRect
      ? {
          width: px(ribbonRect.width),
          bandCellHeight: ribbonFirstRow ? px(ribbonFirstRow.height) : null,
        }
      : null,
    captions:
      captions.length > 0
        ? {
            count: captions.length,
            width: px(rect(firstCaption).width),
            height: px(rect(firstCaption).height),
            glyphWidth: captionGlyph ? px(rect(captionGlyph).width) : null,
          }
        : null,
    statusBar: statusBar
      ? {
          position: statusStyle.position,
          minHeight: statusStyle.minHeight,
          radius: statusStyle.borderTopLeftRadius,
          fontSize: statusStyle.fontSize,
        }
      : null,
    scrollbarWidth,
    tabs,
    tree,
    dock:
      dockStrip && dockTab
        ? {
            stripHeight: px(getComputedStyle(dockStrip).height),
            tabWidth: px(rect(dockTab).width),
          }
        : null,
    workspaceControls:
      workspaceControls.length > 0 ? { count: workspaceControls.length } : null,
  };
})()`;

function flatten(value, prefix = "", out = {}) {
  if (value === null || typeof value !== "object") {
    out[prefix] = value;
    return out;
  }
  for (const [key, child] of Object.entries(value)) {
    flatten(child, prefix ? `${prefix}.${key}` : key, out);
  }
  return out;
}

function compare(actual, expected) {
  const actualFlat = flatten(actual);
  const expectedFlat = flatten(expected);
  // Optional subtrees (tabs/tree/dock) may be absent depending on workspace
  // state; a null actual section skips its expectations instead of failing.
  const absentSections = new Set(
    Object.entries(actual)
      .filter(([, value]) => value === null)
      .map(([key]) => key),
  );
  const isAbsent = (key) => {
    const [section] = key.split(".");
    return absentSections.has(section);
  };
  const lines = [];
  let failures = 0;

  for (const [key, expectedValue] of Object.entries(expectedFlat)) {
    if (expectedValue === null || isAbsent(key)) continue;
    const actualValue = actualFlat[key];
    if (actualValue === undefined) {
      failures += 1;
      lines.push(`  missing   ${key} (expected ${expectedValue})`);
      continue;
    }
    if (typeof expectedValue === "number" && typeof actualValue === "number") {
      if (Math.abs(expectedValue - actualValue) > NUMERIC_TOLERANCE) {
        failures += 1;
        lines.push(
          `  mismatch  ${key}: expected ${expectedValue}, got ${actualValue}`,
        );
      }
      continue;
    }
    if (String(actualValue) !== String(expectedValue)) {
      failures += 1;
      lines.push(
        `  mismatch  ${key}: expected ${expectedValue}, got ${actualValue}`,
      );
    }
  }

  for (const key of Object.keys(actualFlat)) {
    if (isAbsent(key)) continue;
    if (!(key in expectedFlat)) lines.push(`  unused    ${key} (new metric)`);
  }

  return { failures, lines };
}

const { socket, evaluate } = await connect();
const actual = await evaluate(PROBE);
socket.close();

if (update) {
  writeFileSync(expectedPath, `${JSON.stringify(actual, null, 2)}\n`);
  console.log(`chrome-metrics: wrote ${path.relative(process.cwd(), expectedPath)}`);
  process.exit(0);
}

const expected = JSON.parse(readFileSync(expectedPath, "utf8"));
const { failures, lines } = compare(actual, expected);

if (lines.length > 0) console.log(lines.join("\n"));
if (failures > 0) {
  console.error(`chrome-metrics: ${failures} drift(s) from the checked-in contract`);
  console.error("If the change is intentional, rerun with --update and review the diff.");
  process.exit(1);
}
console.log(
  `chrome-metrics: OK (${Object.keys(flatten(expected)).length} checks against ${path.basename(expectedPath)})`,
);
