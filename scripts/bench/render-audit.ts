/**
 * CDP re-render / work audit for the shell interaction cases.
 *
 * Drives the REAL running app (BASALT_CDP=1, port 9222) and reports browser
 * counters around each interaction:
 *
 *   ScriptDuration      JS execution ms
 *   LayoutDuration      layout ms
 *   RecalcStyleDuration style recalc ms
 *   TaskDuration        total main-thread task ms
 *   LayoutCount         layout passes
 *   RecalcStyleCount    style recalcs
 *
 * These are Chromium's own metrics, so they cannot be flattered by our
 * instrumentation. What they CANNOT see is React render counts — a re-render
 * that changes no DOM produces no browser work. Per-component render scope is
 * covered by PaneRenderer.rerender.test.tsx instead; this script is the
 * complement, not a substitute.
 *
 *   bun run scripts/bench/render-audit.ts
 */
import { connect, type Cdp } from "../agent/cdp";

const PORT = Number(process.env.BASALT_CDP_PORT ?? 9222);

interface Metric {
  name: string;
  value: number;
}

const KEYS = [
  "ScriptDuration",
  "LayoutDuration",
  "RecalcStyleDuration",
  "TaskDuration",
  "LayoutCount",
  "RecalcStyleCount",
] as const;

async function metrics(cdp: Cdp): Promise<Record<string, number>> {
  const r = await cdp.send<{ metrics?: Metric[] }>("Performance.getMetrics");
  const out: Record<string, number> = {};
  for (const m of (r?.metrics ?? []) as Metric[]) out[m.name] = m.value;
  return out;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function measure(
  cdp: Cdp,
  label: string,
  action: () => Promise<string>,
  settleMs = 400,
) {
  await sleep(250);
  const before = await metrics(cdp);
  const t0 = performance.now();
  const outcome = await action();
  await sleep(settleMs);
  const wall = performance.now() - t0;
  const after = await metrics(cdp);

  const row: Record<string, string> = {};
  for (const k of KEYS) {
    const d = (after[k] ?? 0) - (before[k] ?? 0);
    row[k] =
      k.endsWith("Count") ? String(Math.round(d)) : `${(d * 1000).toFixed(2)}ms`;
  }
  return { label, did: outcome, wall: `${wall.toFixed(0)}ms`, ...row };
}

/** Click the first file-tree row whose text matches, via the real DOM. */
const clickTreeRow = (match: string) => `(async () => {
  const rows = [...document.querySelectorAll('[data-tree-path], .file-tree-row, [role="treeitem"]')];
  const target = rows.find((r) => (r.textContent || '').includes(${JSON.stringify(match)}) && !r.querySelector('[role="treeitem"]'));
  if (!target) return 'no-row';
  target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  target.click();
  return 'ok';
})()`;

async function main() {
  const cdp = await connect({ port: PORT });
  await cdp.send("Performance.enable");
  await cdp.send("Runtime.enable");

  const url = await cdp.evaluate<string>("location.href");
  const title = await cdp.evaluate<string>("document.title");
  const rows = await cdp.evaluate<number>(
    `document.querySelectorAll('[role="treeitem"]').length`,
  );
  const panes = await cdp.evaluate<number>(
    `document.querySelectorAll('[data-basalt-pane-body]').length`,
  );

  console.log(`target: ${title} ${url}`);
  console.log(`tree rows in DOM: ${rows}   panes: ${panes}\n`);

  const results = [];

  // Case 1: open a note from the file tree.
  results.push(await measure(cdp, "open note (file tree click)", async () => {
    const r = await cdp.evaluate<string>(clickTreeRow("Accusamus"));
    return String(r);
  }));

  // Case 2: typing — 40 synthetic key events into the focused editor.
  results.push(await measure(cdp, "typing 40 keystrokes", async () => {
    const focused = await cdp.evaluate<boolean>(`(() => {
      const cm = document.querySelector('.cm-content');
      if (cm) cm.focus();
      return Boolean(cm);
    })()`);
    if (!focused) return "no-editor";
    for (let i = 0; i < 40; i++) {
      await cdp.send("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: "a",
        text: "a",
        windowsVirtualKeyCode: 65,
      });
      await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "a" });
    }
    return "typed 40";
  }, 600));

  // Case 3: toggle the right dock (ribbon / header button).
  results.push(await measure(cdp, "toggle right dock", async () => {
    const r = await cdp.evaluate<string>(`(() => {
      const btn = [...document.querySelectorAll('button')]
        .find((b) => (b.getAttribute('aria-label') || '').toLowerCase().includes('right dock'));
      if (!btn) return 'no-button';
      btn.click();
      return 'clicked';
    })()`);
    return String(r);
  }));

  // Case: split into two panes, then add a tab to the left pane only.
  // Browser work should stay local; a tree-wide re-render shows as layout churn.
  results.push(await measure(cdp, "split pane (2 panes)", async () => {
    const r = await cdp.evaluate<string>(`(() => {
      const btn = [...document.querySelectorAll('button')]
        .find((b) => /split/i.test(b.getAttribute('aria-label') || b.title || ''));
      if (!btn) return 'no-split-button';
      btn.click();
      return 'clicked';
    })()`);
    return String(r);
  }, 700));

  // Case 4: idle — nothing should happen.
  results.push(await measure(cdp, "open note in second pane", async () => {
    const r = await cdp.evaluate<string>(clickTreeRow("Accusamus Ut"));
    return String(r);
  }, 700));

  results.push(await measure(cdp, "idle (control)", async () => "noop", 600));

  console.table(results);
  process.exit(0);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
