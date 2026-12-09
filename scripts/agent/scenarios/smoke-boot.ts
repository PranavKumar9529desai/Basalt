/**
 * `smoke.boot` — nightly reach gate for app boot and vault open.
 *
 *   bun run agent:run scripts/agent/scenarios/smoke-boot.ts [--note "Smoke Note.md"] [--verdict <path>]
 *
 * Boot only counts when the registry answers, the workspace has a leaf, and
 * the vault index finds the fixture note. A process that started but never
 * opened the vault fails here instead of passing on a live socket.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { arg } from "../args";
import { check, report, waitFor } from "../checks";
import { session } from "../session";

interface AppStatePayload {
  panes: number;
  openTabs: number;
  leaves: { tabCount: number }[];
}

interface SearchPayload {
  items: { path: string }[];
}

const started = Date.now();
const api = await session();
const notePath = arg("note") ?? "Smoke Note.md";
const reach = { booted: false, vaultOpen: false };

try {
  const toolNames = api.info.tools.map((tool) => tool.name);
  const required = ["app_state", "search", "note_open", "editor_state", "read_note"];
  check(
    "registry exposes the smoke tools",
    required.every((name) => toolNames.includes(name)),
    `missing: ${required.filter((name) => !toolNames.includes(name)).join(", ")}`,
  );

  const app = await api.call<AppStatePayload>("app_state");
  reach.booted = app.panes >= 1 && Array.isArray(app.leaves) && app.leaves.length >= 1;
  check(
    "workspace booted with a leaf",
    reach.booted,
    JSON.stringify({ panes: app.panes, leaves: app.leaves.length }),
  );

  const stem = notePath.endsWith(".md") ? notePath.slice(0, -3) : notePath;
  const found = await waitFor(
    "fixture note indexed",
    () => api.call<SearchPayload>("search", { query: stem, limit: 20 }),
    (result) => result.items.some((item) => item.path === notePath),
    { timeoutMs: 15_000 },
  );
  reach.vaultOpen = found.items.some((item) => item.path === notePath);
  check(
    `vault index finds ${notePath}`,
    reach.vaultOpen,
    JSON.stringify(found.items.map((item) => item.path)),
  );
} catch (error) {
  check("boot scenario completed", false, error instanceof Error ? error.message : String(error));
}

check("reach: app booted", reach.booted, "app_state never reported a leaf");
check("reach: vault opened", reach.vaultOpen, "vault index never found the fixture note");

const code = report("smoke.boot", Date.now() - started);
const verdictPath = arg("verdict");
if (verdictPath) {
  mkdirSync(path.dirname(verdictPath), { recursive: true });
  writeFileSync(verdictPath, JSON.stringify({
    scenario: "smoke.boot",
    pass: code === 0 && reach.booted && reach.vaultOpen,
    reach,
    elapsedMs: Date.now() - started,
  }, null, 2) + "\n");
}
process.exitCode = code === 0 && reach.booted && reach.vaultOpen ? 0 : 1;
