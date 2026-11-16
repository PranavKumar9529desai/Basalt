/**
 * Capture the left-dock vault menu: the compact switcher anchored to the
 * footer, with the active vault checked and Manage vaults last.
 *
 *   bun run agent:run scripts/agent/scenarios/vault-menu-shot.ts [--out /tmp/vault-menu.png]
 */
import { arg } from "../args";
import { check, report, waitFor } from "../checks";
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
const out = arg("out") || "/tmp/basalt-vault-menu.png";
const chrome = await api.call<Chrome>("workspace_chrome");
const switcher = chrome.vault?.switcher;
check("vault footer has a switcher", Boolean(switcher), JSON.stringify(chrome.vault));
if (!switcher) {
  process.exitCode = report("workspace.vault-menu", Date.now() - started);
} else {
  const x = Math.round(switcher.x + Math.min(switcher.width / 2, 60));
  const y = Math.round(switcher.y + switcher.height / 2);
  const base = { x, y, button: "left", clickCount: 1 };
  await api.cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  await api.cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", ...base });
  await api.cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...base });

  const rows = await waitFor(
    "vault menu opens",
    () =>
      api.cdp.evaluate<string[]>(`JSON.stringify(
        [...document.querySelectorAll('[role="menu"] [role="menuitem"]')]
          .map((el) => (el.textContent ?? "").trim())
          .filter(Boolean),
      )`).then((text) => JSON.parse(text) as string[]),
    (items) => items.length > 0,
  );
  check("menu has a Manage vaults entry", rows.some((row) => row.includes("Manage vaults")), rows.join(" | "));
  check("menu is not the full modal", !rows.some((row) => row.includes("Registered Vaults")), rows.join(" | "));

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
