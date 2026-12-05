/**
 * Capture the virtual folder base view for a vault folder.
 *
 *   bun run agent:run scripts/agent/scenarios/folder-view-shot.ts --folder Daily --out /tmp/folder-view.png
 */
import { arg } from "../args";
import { check, report } from "../checks";
import { resolveArtifactPath } from "../instance";
import { captureWindow } from "../screenshot";
import { session } from "../session";

const started = Date.now();
const api = await session();
const folderArg = arg("folder") ?? "Daily";
const folder = folderArg === "." ? "" : folderArg;
const uri = `folder://${folder}`;
const out =
  arg("out") ||
  resolveArtifactPath(`folder-view-${folder.replace(/[\\/]/g, "-") || "root"}.png`);

const opened = await api.call<{ tabId: string | null }>("note_open", {
  path: uri,
  mode: "current",
});
check("folder opens a tab", typeof opened.tabId === "string", JSON.stringify(opened));

const tabs = await api.call<{
  items: Array<{ path: string; viewType: string; active: boolean }>;
}>("list_tabs");
const tab = tabs.items.find((t) => t.path === uri);
check("folder tab is a base view", tab?.viewType === "base", JSON.stringify(tab));
check("folder tab is active", tab?.active === true, JSON.stringify(tab));

const rows = await api
  .call<{ rows?: unknown[] }>("bases_state", {
    path: uri,
    pageSize: 20,
  })
  .catch((error: unknown) => ({ error: String(error) }));
check(
  "folder base answers a query",
  Array.isArray(rows.rows) && rows.rows.length > 0,
  JSON.stringify(rows).slice(0, 300),
);

const shot = await captureWindow(api.cdp, out, 2);
check("window captured", shot.bytes > 10_000, JSON.stringify(shot.clip));
console.log(`wrote ${shot.path} (${shot.bytes} B)`);

process.exitCode = report("bases.folder-view-shot", Date.now() - started);
