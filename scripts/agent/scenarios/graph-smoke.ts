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
import { resolveArtifactPath } from "../instance";
import { captureWindow } from "../screenshot";
import { retryingCall, session } from "../session";

interface GraphState {
  open: boolean;
  mode?: "classic" | "map";
  map?: {
    lens: string;
    areaCount: number;
    areaLinkCount: number;
    visibleLeafCount: number;
    expandedAreas: number;
  } | null;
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
const out = arg("out") || resolveArtifactPath("graph-smoke");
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

const results: ScaleResult[] = [];

for (const vault of vaults) {
  const switched = await retryingCall<{ path: string; switched: boolean }>(
    api,
    "vault_switch",
    { path: vault.path },
    90_000,
  );
  check(`${vault.id}: vault switched`, switched.switched, JSON.stringify(switched));

  const opened = await retryingCall<{ tabId: string; viewType: string }>(
    api,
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
  const isLarge = vault.id === "25k";
  const minNodes = isLarge ? 20_000 : 500;
  const deadline = Date.now() + (isLarge ? 240_000 : 120_000);
  for (;;) {
    state = await retryingCall<GraphState>(api, "graph_state");
    const ready = isLarge
      ? state.mode === "map" &&
        (state.map?.areaCount ?? 0) > 0 &&
        (state.map?.visibleLeafCount ?? 0) >= minNodes
      : state.mode === "classic" && (state.nodeCount ?? 0) >= minNodes;
    if (ready && (state.settled === true || (state.alpha ?? 1) <= 0.002)) {
      break;
    }
    if (Date.now() > deadline) break;
    await delay(250);
  }

  check(`${vault.id}: graph mounted`, state.open === true, JSON.stringify(state));
  if (isLarge) {
    check(
      `${vault.id}: Map overview`,
      state.mode === "map" &&
        (state.map?.visibleLeafCount ?? 0) >= minNodes &&
        (state.map?.areaCount ?? 0) > 0,
      JSON.stringify(state.map),
    );
    check(
      `${vault.id}: overview caps (no leaf dots)`,
      !!state.map &&
        state.map.areaCount <= 300 &&
        state.map.areaLinkCount <= 600 &&
        (state.nodeCount ?? Number.POSITIVE_INFINITY) === state.map.areaCount,
      JSON.stringify({ map: state.map, nodeCount: state.nodeCount }),
    );
  } else {
    check(
      `${vault.id}: full Classic graph`,
      state.mode === "classic" && (state.nodeCount ?? 0) >= minNodes,
      `${state.nodeCount ?? 0} nodes (need ${minNodes})`,
    );
  }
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

  const refit = await retryingCall<{ refit: boolean }>(api, "graph_refit");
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
await retryingCall(api, "graph_open", {}, 120_000);
let cached: GraphState = { open: false };
const cacheDeadline = Date.now() + 30_000;
for (;;) {
  cached = await retryingCall<GraphState>(api, "graph_state");
  if (cached.open && cached.settled === true) break;
  if (Date.now() > cacheDeadline) break;
  await delay(250);
}
check(
  "cache: 25k reopened",
  cached.open === true &&
    cached.mode === "map" &&
    (cached.map?.visibleLeafCount ?? 0) >= 20_000,
  JSON.stringify(cached),
);
check(
  "cache: 25k reopened settled Map",
  cached.open === true &&
    cached.mode === "map" &&
    (cached.map?.visibleLeafCount ?? 0) >= 20_000 &&
    (cached.map?.areaCount ?? 0) > 0 &&
    cached.settled === true &&
    (cached.alpha ?? 1) <= 0.002,
  JSON.stringify(cached),
);
console.log(
  `cache: 25k reopened ${cached.map?.areaCount ?? "?"} areas · ${cached.map?.visibleLeafCount ?? "?"} notes · alpha ${cached.alpha ?? "?"}`,
);

for (const result of results) {
  console.log(
    `${result.vault}: mode ${result.state.mode ?? "?"} · ` +
      `${result.state.mode === "map" ? `${result.state.map?.areaCount ?? "?"} areas / ${result.state.map?.visibleLeafCount ?? "?"} notes` : `${result.state.nodeCount ?? "?"} graph nodes`} · ` +
      `alpha ${result.state.alpha ?? "?"} · settled ${result.state.settled} · ` +
      `${result.bytes} B → ${result.screenshot}`,
  );
}
console.log(`wrote ${reportPath}`);

process.exitCode = report("graph.smoke.scales", Date.now() - started);
