/**
 * Capture the editor context menu as rendered — the shape, the icons, and which
 * rows appear — without a pointer.
 *
 * The menu is opened by the `context_menu_open` tool, which reuses the editor's
 * own `contextmenu` handler, then closed again with a protocol Escape so the
 * app is left as it was found.
 *
 *   bun run agent:run scripts/agent/scenarios/context-menu-shot.ts \
 *     [--note path.md] [--line N] [--submenu] [--table-picker] [--out /tmp/context-menu.png]
 */
import { arg, flag } from "../args";
import { check, report } from "../checks";
import { resolveArtifactPath } from "../instance";
import { captureElement } from "../screenshot";
import { session } from "../session";

const started = Date.now();
const api = await session();

const out = arg("out") || resolveArtifactPath("context-menu.png");
const note = arg("note") || undefined;
const line = arg("line") ? Number(arg("line")) : undefined;

const opened = await api.call<{
  path: string;
  selection: { text: string };
  handled: boolean;
  point: { x: number; y: number };
}>("context_menu_open", { path: note, line, selectWord: true });
check("menu opened through the editor handler", opened.handled, JSON.stringify(opened));
await api.cdp.evaluate(`(() => {
  const style = document.createElement('style');
  style.id = 'context-menu-shot-settle';
  style.textContent = '[data-slot="context-menu-content"],[data-slot="context-menu-sub-content"]{animation:none!important;transform:none!important}';
  document.head.append(style);
})()`);
await new Promise((resolve) => setTimeout(resolve, 40));
const rows = await api.cdp.evaluate<string>(`JSON.stringify((() => {
  const root = document.querySelector('[data-slot="context-menu-content"]');
  if (!root) return [];
  return [...root.querySelectorAll(':scope > [role="menuitem"]')]
    .map((el) => el.querySelector('.context-menu-label')?.textContent?.trim())
    .filter(Boolean);
})())`);
const items = JSON.parse(rows) as string[];
check("Select all row present", items.includes("Select all"), items.join(" | "));
check("Insert submenu row present", items.includes("Insert"), items.join(" | "));
const box = await api.cdp.evaluate<string>(`JSON.stringify((() => {
  const el = document.querySelector('[data-slot="context-menu-content"]');
  if (!el) return null;
  const { x, y, width, height } = el.getBoundingClientRect();
  return {
    x, y, width, height, clientWidth: el.clientWidth, clientHeight: el.clientHeight,
    rows: [...el.querySelectorAll(':scope > [role="menuitem"]')].map((row) => {
      const rect = row.getBoundingClientRect();
      return { top: Math.round(rect.top), height: Math.round(rect.height) };
    }),
  };
})())`);

const shot = await captureElement(api.cdp, '[data-slot="context-menu-content"]', out, { margin: 12, scale: 2 });
if (flag("submenu")) {
  const point = await api.cdp.evaluate<{ x: number; y: number }>(`(() => {
    const root = document.querySelector('[data-slot="context-menu-content"]');
    const row = [...(root?.querySelectorAll(':scope > [role="menuitem"]') ?? [])]
      .find((el) => el.querySelector('.context-menu-label')?.textContent?.trim() === 'Insert');
    if (!row) throw new Error('Insert submenu row not found');
    const rect = row.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  })()`);
  await api.cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
  await new Promise((resolve) => setTimeout(resolve, 180));
  const submenu = await api.cdp.evaluate<{ x: number; y: number; width: number; height: number }>(`(() => {
    const el = [...document.querySelectorAll('[data-slot="context-menu-sub-content"]')]
      .find((item) => item.getClientRects().length > 0 && (item.textContent ?? '').includes('Footnote'));
    if (!el) throw new Error('Insert submenu did not open');
    el.setAttribute('data-agent-menu-capture', 'insert');
    const rect = el.getBoundingClientRect();
    return { x: rect.left + 24, y: rect.top + 24, width: rect.width, height: rect.height };
  })()`);
  await api.cdp.send("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x: submenu.x,
    y: submenu.y,
  });
  await new Promise((resolve) => setTimeout(resolve, 180));
  const stayedOpen = await api.cdp.evaluate<boolean>(`[...document.querySelectorAll('[data-slot="context-menu-sub-content"]')]
    .some((item) => item.getClientRects().length > 0 && (item.textContent ?? '').includes('Footnote'))`);
  check("Insert submenu stays open while pointer enters it", stayedOpen, String(stayedOpen));
  if (flag("table-picker")) {
    const tablePoint = await api.cdp.evaluate<{ x: number; y: number }>(`(() => {
      const row = [...document.querySelectorAll('[aria-label="Table"]')]
        .find((item) => item.getClientRects().length > 0 && item.getAttribute('role') === 'menuitem');
      if (!row) {
        const labels = [...document.querySelectorAll('[data-slot="context-menu-sub-content"]')]
          .filter((item) => item.getClientRects().length > 0)
          .map((item) => ({ label: item.getAttribute('aria-label'), text: (item.textContent ?? '').slice(0, 160) }));
        throw new Error('Table picker row not found in Insert flyout: ' + JSON.stringify(labels));
      }
      const rect = row.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    })()`);
    await api.cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...tablePoint });
    await new Promise((resolve) => setTimeout(resolve, 180));
    const grid = await api.cdp.evaluate<{ count: number; x: number; y: number; width: number; height: number; inside: boolean }>(`(() => {
      const el = [...document.querySelectorAll('[role="listbox"][aria-label="Table size"]')]
        .find((item) => item.getClientRects().length > 0);
      if (!el) throw new Error('Table size grid did not open');
      const panel = el.closest('[role="menu"]');
      if (!panel) throw new Error('Table picker panel not found');
      panel.setAttribute('data-agent-menu-capture', 'table-picker');
      const rect = panel.getBoundingClientRect();
      return {
        count: el.querySelectorAll('[role="option"]').length,
        x: rect.left + 24,
        y: rect.top + 24,
        width: rect.width,
        height: rect.height,
        inside:
          rect.left >= 0 && rect.top >= 0 &&
          rect.right <= innerWidth && rect.bottom <= innerHeight,
      };
    })()`);
    check("Table picker renders the full grid", grid.count === 80, String(grid.count));
    check(
      "Table picker stays inside the window",
      grid.inside,
      JSON.stringify({ x: grid.x - 24, y: grid.y - 24, width: grid.width, height: grid.height }),
    );
    const cellPoint = await api.cdp.evaluate<{ x: number; y: number }>(`(() => {
      const grid = [...document.querySelectorAll('[role="listbox"][aria-label="Table size"]')]
        .find((item) => item.getClientRects().length > 0);
      const cell = grid?.querySelectorAll('[role="option"]')[9];
      if (!cell) throw new Error('Table picker cell not found');
      const rect = cell.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    })()`);
    await api.cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...cellPoint });
    await new Promise((resolve) => setTimeout(resolve, 80));
    const selectionWorks = await api.cdp.evaluate<boolean>(`(() => {
      const grid = [...document.querySelectorAll('[role="listbox"][aria-label="Table size"]')]
        .find((item) => item.getClientRects().length > 0);
      return grid?.querySelectorAll('[role="option"][aria-selected="true"]').length === 4;
    })()`);
    check("Table picker hover selects the same rectangle", selectionWorks, String(selectionWorks));
    const tableShot = await captureElement(
      api.cdp,
      '[data-agent-menu-capture="table-picker"]',
      `${out.replace(/\.png$/i, "")}-table-picker.png`,
      { margin: 12, scale: 2 },
    );
    check("Table picker captured", tableShot.bytes > 1_000, JSON.stringify(tableShot.clip));
    await api.cdp.evaluate(`document.querySelector('[data-agent-menu-capture="table-picker"]')?.removeAttribute('data-agent-menu-capture')`);
    console.log(`wrote ${tableShot.path} (${tableShot.bytes} B; picker ${grid.width}×${grid.height})`);
  }
  const flyout = await captureElement(
    api.cdp,
    '[data-agent-menu-capture="insert"]',
    `${out.replace(/\.png$/i, "")}-insert.png`,
    { margin: 12, scale: 2 },
  );
  await api.cdp.evaluate(`document.querySelector('[data-agent-menu-capture="insert"]')?.removeAttribute('data-agent-menu-capture')`);
  check("Insert flyout captured", flyout.bytes > 1_000, JSON.stringify(flyout.clip));
  console.log(`wrote ${flyout.path} (${flyout.bytes} B; flyout ${submenu.width}×${submenu.height}; pointer remained over it)`);
}
await api.cdp.evaluate(`document.querySelector('#context-menu-shot-settle')?.remove()`);
check("menu captured", shot.bytes > 1_000, JSON.stringify(shot.clip));
console.log(`wrote ${shot.path} (${shot.bytes} B, ${items.length} rows; box ${box})`);

// Escape first closes an open flyout, then the editor menu itself.
for (let attempt = 0; attempt < (flag("table-picker") ? 3 : flag("submenu") ? 2 : 1); attempt += 1) {
  for (const type of ["keyDown", "keyUp"]) {
    await api.cdp.send("Input.dispatchKeyEvent", {
      type,
      key: "Escape",
      code: "Escape",
      windowsVirtualKeyCode: 27,
    });
  }
}
const after = await api.cdp.evaluate<string | null>(
  `(() => { const menu = document.querySelector('[data-slot="context-menu-content"]'); return menu ? "open" : "closed"; })()`,
);
check("menu closed after capture", after === "closed", String(after));

process.exitCode = report("context-menu.shot", Date.now() - started);
