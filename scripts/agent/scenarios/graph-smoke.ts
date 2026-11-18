/**
 * Real-app graph smoke test at 1k and 25k notes.
 *
 * Switches the running app to each vault, opens the Graph leaf, waits for the
 * layout to stop cooling, and captures the window. The report includes the
 * graph node/edge count, cooling alpha, camera and render stats so the
 * screenshots are tied to measured state.
 *
 *   PORT=1465 BASALT_CDP_PORT=9333 bun run agent:run \
 *     scripts/agent/scenarios/graph-smoke.ts \
 *     --vault1k /path/to/vault --vault25k /path/to/large-vault \
 *     --out /tmp/basalt-graph-smoke
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { arg } from "../args";
import { check, report } from "../checks";
import { captureWindow } from "../screenshot";
import { session } from "../session";

interface GraphState {
  open: boolean;
  nodeCount?: number;
  alpha?: number | null;
  settled?: boolean;
  view?: { scale: number; ox: number; oy: number };
  bounds?: {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
  };
  renderStats?: unknown;
}

interface ScaleResult {
  vault: string;
  path: string;
  engine: string;
  state: GraphState;
  screenshot: string;
  bytes: number;
}

const started = Date.now();
const api = await session();
await api.cdp.send("Page.bringToFront");
const out = arg("out") || "/tmp/basalt-graph-smoke";
mkdirSync(out, { recursive: true });

const engine = (arg("engine") || "").toLowerCase();
if (engine && engine !== "wasm" && engine !== "gpu") {
  throw new Error("graph-smoke --engine must be wasm or gpu");
}
if (engine) {
  await api.cdp.evaluate(
    `localStorage.setItem("basalt_graph_engine", ${JSON.stringify(engine)})`,
  );
  await api.cdp.send("Page.reload", { ignoreCache: true });
  await delay(1500);
}

const vault1k = arg("vault1k") || process.env.BASALT_VAULT_1K;
const vault25k = arg("vault25k") || process.env.BASALT_VAULT_25K;
if (!vault1k || !vault25k) {
  throw new Error(
    "graph-smoke requires --vault1k <path> and --vault25k <path>",
  );
}
const vaults = [
  { id: "1k", path: vault1k },
  { id: "25k", path: vault25k },
];

/** Retry a registry call while a vault switch rehydrates the workspace. */
async function call<T>(
  name: string,
  args: Record<string, unknown> = {},
  timeoutMs = 30_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      return await api.call<T>(name, args);
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await delay(250);
    }
  }
}

const results: ScaleResult[] = [];

for (const vault of vaults) {
  await api.cdp.send("Page.bringToFront");
  const switched = await call<{ path: string; switched: boolean }>(
    "vault_switch",
    { path: vault.path },
    90_000,
  );
  check(`${vault.id}: vault switched`, switched.switched, JSON.stringify(switched));

  const opened = await call<{ tabId: string; viewType: string }>(
    "graph_open",
  );
  check(
    `${vault.id}: graph opened`,
    typeof opened.tabId === "string" &&
      opened.tabId.length > 0 &&
      opened.viewType === "graph",
    JSON.stringify(opened),
  );

  let state: GraphState = { open: false };
  const minNodes = vault.id === "25k" ? 20_000 : 500;
  const deadline = Date.now() + (vault.id === "25k" ? 240_000 : 120_000);
  for (;;) {
    state = await call<GraphState>("graph_state");
    if (
      state.open &&
      (state.nodeCount ?? 0) >= minNodes &&
      (state.settled === true || (state.alpha ?? 1) <= 0.002)
    ) {
      break;
    }
    if (Date.now() > deadline) break;
    await delay(250);
  }

  check(`${vault.id}: graph mounted`, state.open === true, JSON.stringify(state));
  check(
    `${vault.id}: full graph`,
    (state.nodeCount ?? 0) >= minNodes,
    `${state.nodeCount ?? 0} nodes (need ${minNodes})`,
  );
  const bounds = state.bounds;
  check(
    `${vault.id}: finite bounds`,
    !!bounds &&
      [bounds.minX, bounds.minY, bounds.maxX, bounds.maxY].every(
        Number.isFinite,
      ) &&
      bounds.maxX > bounds.minX &&
      bounds.maxY > bounds.minY,
    JSON.stringify(bounds),
  );
  check(
    `${vault.id}: layout settled`,
    state.settled === true || (state.alpha ?? 1) <= 0.002,
    JSON.stringify(state),
  );

  const refit = await call<{ refit: boolean }>("graph_refit");
  check(`${vault.id}: graph refit`, refit.refit === true, JSON.stringify(refit));
  await delay(300);
  const shot = await captureWindow(api.cdp, join(out, `${vault.id}.png`), 1);
  check(`${vault.id}: screenshot written`, shot.bytes > 10_000, `${shot.bytes} B`);

  results.push({
    vault: vault.id,
    path: vault.path,
    engine: engine || "auto",
    state,
    screenshot: shot.path,
    bytes: shot.bytes,
  });
}

const reportPath = join(out, "report.json");
writeFileSync(reportPath, JSON.stringify(results, null, 2));

// Same-vault reopen: the 25k layout was saved on settle. A page reload restores
// the graph tab; the exact cached view comes back at rest (alpha 0), not
// cooling from the reference spiral again.
await api.cdp.send("Page.reload", { ignoreCache: true });
await call("graph_open", {}, 120_000);
let cached: GraphState = { open: false };
const cacheDeadline = Date.now() + 30_000;
for (;;) {
  cached = await call<GraphState>("graph_state");
  if (cached.open && cached.settled === true) break;
  if (Date.now() > cacheDeadline) break;
  await delay(250);
}
check(
  "cache: 25k reopened",
  cached.open === true && (cached.nodeCount ?? 0) >= 20_000,
  JSON.stringify(cached),
);
check(
  "cache: 25k reopened settled",
  cached.open === true &&
    (cached.nodeCount ?? 0) >= 20_000 &&
    cached.settled === true &&
    (cached.alpha ?? 1) <= 0.002,
  JSON.stringify(cached),
);
console.log(
  `cache: 25k reopened ${cached.nodeCount ?? "?"} nodes · alpha ${cached.alpha ?? "?"}`,
);

for (const result of results) {
  console.log(
    `${result.vault}: ${result.state.nodeCount ?? "?"} graph nodes · ` +
      `alpha ${result.state.alpha ?? "?"} · settled ${result.state.settled} · ` +
      `${result.bytes} B → ${result.screenshot}`,
  );
}
console.log(`wrote ${reportPath}`);

process.exitCode = report("graph.smoke.scales", Date.now() - started);
