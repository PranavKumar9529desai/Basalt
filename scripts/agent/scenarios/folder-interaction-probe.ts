/**
 * Live probe for folder-base interaction polish (issue #285): empty-folder OS
 * drop, narrow breadcrumbs, the roving keyboard cursor, the in-place selection
 * toolbar, and Shift+F10.
 *
 *   bun run agent:run scripts/agent/scenarios/folder-interaction-probe.ts --folder DSA
 *
 * Requires an isolated agent dev instance (`bun run agent:dev`); it creates a
 * temporary nested folder in that instance's vault copy and removes it again.
 */
import fs from "node:fs";
import path from "node:path";
import { arg } from "../args";
import { check, report, waitFor } from "../checks";
import { getActiveDevInstance, session } from "../session";

const started = Date.now();
const api = await session();
const marker = getActiveDevInstance();
if (!marker) {
  throw new Error(
    "folder interaction probe needs a dev instance (bun run agent:dev)",
  );
}
const vault = marker.vaultCopy;
const folder = (arg("folder") || "DSA").replace(/^\/+|\/+$/g, "");
if (!fs.existsSync(path.join(vault, folder))) {
  throw new Error(`folder not found in the dev vault copy: ${folder}`);
}

const sleep = (ms: number) => {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, ms);
  return promise;
};

const stamp = Date.now();
const probeRoot = `folder-probe-${stamp}`;
const emptyRel = path.posix.join(folder, probeRoot, "nested", "empty");
const emptyDir = path.join(vault, emptyRel);
fs.mkdirSync(emptyDir, { recursive: true });
const emptyUri = `folder://${emptyRel}`;
const noteName = `live-drop-probe-${stamp}.md`;
const droppedPath = path.join(emptyDir, noteName);
const viewport = await api.cdp.evaluate<{ width: number; height: number }>(
  "({ width: window.innerWidth, height: window.innerHeight })",
);

try {
  await api.call("note_open", { path: emptyUri, mode: "current" });
  await sleep(800);

  const empty = await api.cdp.evaluate<{ hasEmpty: boolean; hasCard: boolean }>(
    `(() => ({
      hasEmpty: document.body.innerText.includes("No results."),
      hasCard: !!document.querySelector("[data-grid-card-key]"),
    }))()`,
  );
  check(
    "empty folder renders the empty state",
    empty.hasEmpty && !empty.hasCard,
    JSON.stringify(empty),
  );

  const drop = await api.cdp.evaluate<{
    overlay: boolean;
    types: string[];
    error?: string;
  }>(`(async () => {
    const empty = Array.from(document.querySelectorAll("div"))
      .filter((element) => element.textContent.trim() === "No results.")
      .at(-1);
    if (!empty) {
      return { overlay: false, types: [], error: "empty state not found" };
    }
    const target = empty.parentElement;
    const transfer = new DataTransfer();
    transfer.items.add(new File(
      ["# live drop probe\\n\\nDropped from the OS.\\n"],
      ${JSON.stringify(noteName)},
      { type: "text/markdown" },
    ));
    const fire = (type) =>
      target.dispatchEvent(
        new DragEvent(type, {
          bubbles: true,
          cancelable: true,
          dataTransfer: transfer,
        }),
      );
    fire("dragenter");
    await new Promise((resolve) => setTimeout(resolve, 150));
    const overlay = !!document.querySelector("[data-external-drop-overlay]");
    fire("dragover");
    fire("drop");
    return { overlay, types: Array.from(transfer.types) };
  })()`);
  check(
    "drag-over cue appears over an empty folder",
    drop.overlay,
    JSON.stringify(drop),
  );

  let indexed = false;
  try {
    await waitFor(
      "dropped note is indexed",
      () =>
        api.call<{ rows?: unknown[] }>("bases_state", {
          path: emptyUri,
          pageSize: 20,
        }),
      (state) => Array.isArray(state.rows) && state.rows.length > 0,
      { timeoutMs: 10_000, intervalMs: 250 },
    );
    indexed = true;
  } catch {
    indexed = false;
  }
  let bytes = "";
  try {
    bytes = await waitFor(
      "dropped note bytes",
      () => (fs.existsSync(droppedPath) ? fs.readFileSync(droppedPath, "utf8") : ""),
      (text) => text.includes("Dropped from the OS."),
      { timeoutMs: 5_000, intervalMs: 100 },
    );
  } catch {
    bytes = fs.existsSync(droppedPath)
      ? fs.readFileSync(droppedPath, "utf8")
      : "";
  }
  check(
    "OS drop imports markdown into the empty folder",
    indexed && bytes.includes("Dropped from the OS."),
    JSON.stringify({ indexed, droppedPath, bytes: bytes.slice(0, 120) }),
  );

  await api.cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 620,
    height: 800,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await sleep(500);
  const crumbs = await api.cdp.evaluate<{
    compact: boolean;
    overflow: boolean;
    text: string;
  }>(`(() => {
    const nav = document.querySelector('nav[aria-label="Folder breadcrumbs"]');
    return {
      compact: nav?.getAttribute("data-breadcrumbs-compact") === "true",
      overflow: !!nav?.querySelector('button[aria-label="Show hidden folders"]'),
      text: nav?.textContent ?? "",
    };
  })()`);
  check(
    "narrow breadcrumbs collapse leading segments",
    crumbs.compact && crumbs.overflow,
    JSON.stringify(crumbs),
  );
  await api.cdp.send("Emulation.setDeviceMetricsOverride", {
    width: viewport.width,
    height: viewport.height,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await sleep(500);

  await api.call("note_open", {
    path: folder ? `folder://${folder}` : "folder://",
    mode: "current",
  });
  await sleep(700);

  const keyboard = await api.cdp.evaluate<{
    before: string | null;
    tabBefore: number[];
    tabAfter: number[];
    prevented: boolean;
    active: string | null;
    columns: string | null;
    error?: string;
  }>(`(async () => {
    const cells = Array.from(document.querySelectorAll("[data-grid-card-key]"));
    const surfaceFor = (cell) =>
      cell.querySelector('[data-card-surface="true"]');
    const first = cells[0];
    const second = cells[1];
    const surface = first && surfaceFor(first);
    if (!first || !second || !(surface instanceof HTMLElement)) {
      return {
        before: null,
        tabBefore: [],
        tabAfter: [],
        prevented: false,
        active: null,
        columns: null,
        error: "not enough cards",
      };
    }
    surface.focus();
    const before = first.getAttribute("data-grid-card-key");
    const tabBefore = [surfaceFor(first)?.tabIndex, surfaceFor(second)?.tabIndex];
    const row = document.querySelector('[role="row"]');
    const columns = row?.style.gridTemplateColumns ?? null;
    const columnCount = Number(/repeat\\((\\d+)/.exec(columns ?? "")?.[1] ?? 1);
    const event = new KeyboardEvent("keydown", {
      key: columnCount > 1 ? "ArrowRight" : "ArrowDown",
      bubbles: true,
      cancelable: true,
    });
    surface.dispatchEvent(event);
    await new Promise((resolve) => setTimeout(resolve, 250));
    const tabAfter = [surfaceFor(first)?.tabIndex, surfaceFor(second)?.tabIndex];
    const slot = document.activeElement?.closest?.("[data-grid-card-key]");
    return {
      before,
      tabBefore,
      tabAfter,
      prevented: event.defaultPrevented,
      active: slot?.getAttribute("data-grid-card-key") ?? null,
      columns,
    };
  })()`);
  check(
    "roving keyboard cursor advances",
    keyboard.prevented &&
      keyboard.tabBefore[0] === 0 &&
      keyboard.tabBefore[1] === -1 &&
      keyboard.tabAfter[0] === -1 &&
      keyboard.tabAfter[1] === 0,
    JSON.stringify(keyboard),
  );

  const morph = await api.cdp.evaluate<{
    controls: boolean;
    count: string | null;
    selected: number;
    toolbars: number;
    text: string;
  }>(`(async () => {
    const cells = Array.from(document.querySelectorAll("[data-grid-card-key]"));
    const target = cells.find((cell) =>
      cell.querySelector('[data-card-surface="true"]'),
    );
    const surface = target?.querySelector('[data-card-surface="true"]');
    surface?.dispatchEvent(new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      ctrlKey: true,
    }));
    await new Promise((resolve) => setTimeout(resolve, 200));
    const controls = document.querySelector('[data-folder-toolbar-selection="true"]');
    return {
      controls: !!controls,
      count:
        document.querySelector('[data-folder-selection-count="true"]')
          ?.textContent ?? null,
      selected: document.querySelectorAll(
        '[data-grid-card-key][data-selected="true"]',
      ).length,
      toolbars: document.querySelectorAll('[data-folder-toolbar="true"]').length,
      text: (controls?.textContent ?? "").slice(0, 160),
    };
  })()`);
  check(
    "Ctrl+click morphs the toolbar in place",
    morph.controls &&
      morph.count === "1 selected" &&
      morph.selected === 1 &&
      morph.toolbars === 1,
    JSON.stringify(morph),
  );

  const cleared = await api.cdp.evaluate<{
    controls: boolean;
    selected: number;
  }>(`(async () => {
    const controls = document.querySelector('[data-folder-toolbar-selection="true"]');
    const done = Array.from(controls?.querySelectorAll("button") ?? []).find(
      (button) => button.textContent.trim() === "Done",
    );
    done?.click();
    await new Promise((resolve) => setTimeout(resolve, 200));
    return {
      controls: !!document.querySelector('[data-folder-toolbar-selection="true"]'),
      selected: document.querySelectorAll(
        '[data-grid-card-key][data-selected="true"]',
      ).length,
    };
  })()`);
  check(
    "Done restores the normal toolbar",
    !cleared.controls && cleared.selected === 0,
    JSON.stringify(cleared),
  );

  const menu = await api.cdp.evaluate<{ open: boolean; text: string }>(
    `(async () => {
      const surface = document.querySelector(
        '[data-grid-card-key] [data-card-surface="true"]',
      );
      surface?.focus();
      surface?.dispatchEvent(new KeyboardEvent("keydown", {
        key: "F10",
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }));
      await new Promise((resolve) => setTimeout(resolve, 250));
      const menu = document.querySelector('[role="menu"]');
      return { open: !!menu, text: (menu?.textContent ?? "").slice(0, 160) };
    })()`,
  );
  check("Shift+F10 opens the item menu", menu.open, JSON.stringify(menu));
  await api.cdp.evaluate(
    `document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`,
  );
} finally {
  fs.rmSync(path.join(vault, folder, probeRoot), {
    recursive: true,
    force: true,
  });
  await api.call("note_open", {
    path: folder ? `folder://${folder}` : "folder://",
    mode: "current",
  }).catch(() => undefined);
}

process.exitCode = report("bases.folder-interaction", Date.now() - started);
