/**
 * Capture the pane tab header as rendered — the band hairline, the active tab's
 * open bottom edge and the tab geometry — then print the measured numbers.
 *
 *   bun run agent:run scripts/agent/scenarios/chrome-shot.ts [--out /tmp/tab-header.png]
 */
import { arg } from "../args";
import { check, report } from "../checks";
import { resolveArtifactPath } from "../instance";
import { captureElement } from "../screenshot";
import { session } from "../session";

interface Chrome {
  headers: Array<{ kind: string; height: number; slots: string[] }>;
  tab: { box: { height: number } | null; minWidth: string; maxWidth: string } | null;
}

const started = Date.now();
const api = await session();
const out = arg("out") || resolveArtifactPath("tab-header.png");
const chrome = await api.call<Chrome>("workspace_chrome");
const header = chrome.headers.find((entry) => entry.kind === "pane");
check("pane header is a 40px band", header?.height === 40, JSON.stringify(header));
check("tab fills the band down to the rule", chrome.tab?.box?.height === 39, JSON.stringify(chrome.tab?.box));
check("tab is content-sized up to 320px", chrome.tab?.maxWidth === "320px", chrome.tab?.maxWidth);

const shot = await captureElement(api.cdp, '[role="tablist"]', out, {
  margin: 8,
  scale: 2,
});
check("tab header captured", shot.bytes > 1_000, JSON.stringify(shot.clip));
console.log(`wrote ${shot.path} (${shot.bytes} B)`);

const hasVaultProfile = await api.cdp.evaluate<boolean>(
  'Boolean(document.querySelector("[data-vault-profile]"))',
);
if (hasVaultProfile) {
  const vaultShot = await captureElement(
    api.cdp,
    "[data-vault-profile]",
    out.replace(/\.png$/, "-vault.png"),
    { margin: 8, scale: 2 },
  );
  check("vault profile captured", vaultShot.bytes > 1_000, JSON.stringify(vaultShot.clip));
  console.log(`wrote ${vaultShot.path} (${vaultShot.bytes} B)`);
}

const dockShot = await captureElement(
  api.cdp,
  '[data-dock-group-id]',
  out.replace(/\.png$/, "-dock.png"),
  { margin: 8, scale: 2 },
);
check("dock header captured", dockShot.bytes > 1_000, JSON.stringify(dockShot.clip));
console.log(`wrote ${dockShot.path} (${dockShot.bytes} B)`);
process.exitCode = report("workspace.chrome-shot", Date.now() - started);
