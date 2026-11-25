/**
 * Capture the left-dock vault menu: the compact switcher anchored to the
 * footer, with the active vault checked and the palette entry last.
 *
 *   bun run agent:run scripts/agent/scenarios/vault-menu-shot.ts [--out /tmp/vault-menu.png]
 */
import { arg } from "../args";
import { check, report, waitFor } from "../checks";
import { resolveArtifactPath } from "../instance";
import { captureElement } from "../screenshot";
import { session } from "../session";

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Chrome {
  vault: { box: Box; switcher: Box | null } | null;
}

const started = Date.now();
const api = await session();
const out = arg("out") || resolveArtifactPath("vault-menu.png");
const chrome = await api.call<Chrome>("workspace_chrome");
const switcher = chrome.vault?.switcher;
check("vault footer has a switcher", Boolean(switcher), JSON.stringify(chrome.vault));
if (!switcher) {
  process.exitCode = report("workspace.vault-menu", Date.now() - started);
} else {
  const readRows = () =>
    api.cdp.evaluate<string[]>(`JSON.stringify(
      [...document.querySelectorAll('[role="menu"] [role="menuitem"]')]
        .map((el) => (el.textContent ?? "").trim())
        .filter(Boolean),
    )`).then((text) => JSON.parse(text) as string[]);

  let rows: string[] = [];
  for (let attempt = 0; attempt < 4 && rows.length === 0; attempt += 1) {
    const fresh = await api.call<Chrome>("workspace_chrome");
    const target = fresh.vault?.switcher ?? switcher;
    const x = Math.round(target.x + Math.min(target.width / 2, 60));
    const y = Math.round(target.y + target.height / 2);
    const base = { x, y, button: "left", clickCount: 1 };
    await api.cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await api.cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", ...base });
    await api.cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...base });
    try {
      rows = await waitFor("vault menu opens", readRows, (items) => items.length > 0, {
        timeoutMs: 600,
      });
    } catch {
      // The window may have moved under the click; re-read and retry.
    }
  }
  check("vault menu opened", rows.length > 0, rows.join(" | "));
  check("menu has a Change vault entry", rows.some((row) => row.includes("Change vault")), rows.join(" | "));
  check("menu is not the full modal", !rows.some((row) => row.includes("Registered Vaults")), rows.join(" | "));
  const menuBox = await api.cdp.evaluate<{ x: number; right: number; bottom: number }>(`(() => {
    const menu = document.querySelector('[role="menu"]');
    if (!menu) return { x: 0, right: 0, bottom: 0 };
    const rect = menu.getBoundingClientRect();
    return { x: rect.x, right: rect.right, bottom: rect.bottom };
  })()`);
  check(
    "menu opens beside the footer, not over it",
    menuBox.x >= (chrome.vault?.box.x ?? 0) + (chrome.vault?.box.width ?? 0) - 8,
    JSON.stringify({ menuBox, vault: chrome.vault?.box }),
  );

  await waitFor(
    "menu settles",
    () =>
      api.cdp.evaluate<number>(
        `Number(getComputedStyle(document.querySelector('[role="menu"]')).opacity)`,
      ),
    (opacity) => opacity === 1,
  );
  await api.cdp.evaluate(
    `new Promise((resolve) => setTimeout(() => resolve(true), 150))`,
  );
  const shot = await captureElement(api.cdp, '[role="menu"]', out, {
    margin: 12,
    scale: 2,
  });
  check("vault menu captured", shot.bytes > 1_000, JSON.stringify(shot.clip));
  console.log(`wrote ${shot.path} (${shot.bytes} B)`);

  for (const type of ["keyDown", "keyUp"]) {
    await api.cdp.send("Input.dispatchKeyEvent", {
      type,
      key: "Escape",
      code: "Escape",
      windowsVirtualKeyCode: 27,
    });
  }
  process.exitCode = report("workspace.vault-menu", Date.now() - started);
}
