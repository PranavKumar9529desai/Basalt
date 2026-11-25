/**
 * Graph timelapse animation probe.
 *
 * The acceptance for a smooth timelapse is measured, not eyeballed: the camera
 * must not move, the nodes sampled right after `graph:animate` must keep their
 * screen positions as the animation advances, and every tracked path must stay
 * in the active map. The per-tick subset rebuild this replaced failed all
 * three: it re-sorted the active map and re-ran the layout on every tick.
 *
 *   PORT=1465 BASALT_CDP_PORT=9333 bun run agent:run \
 *     scripts/agent/scenarios/graph-animation.ts \
 *     --vault /path/to/1k-vault --out /tmp/basalt-graph-animation
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { arg } from "../args";
import { check, report } from "../checks";
import { resolveArtifactPath } from "../instance";
import { captureWindow } from "../screenshot";
import { retryingCall, session } from "../session";

interface GraphSample {
  path: string;
  x: number;
  y: number;
  screenX: number;
  screenY: number;
  alpha: number;
}

interface GraphState {
  open: boolean;
  nodeCount?: number;
  alpha?: number | null;
  settled?: boolean;
  view?: { scale: number; ox: number; oy: number };
  sample?: GraphSample[];
  progression?: {
    total: number;
    revealed: number;
    p: number;
    running: boolean;
  } | null;
}

const SAMPLE = 20;
const POSITION_TOLERANCE_PX = 1;
const started = Date.now();
const api = await session();
await api.cdp.send("Page.bringToFront");
const out = arg("out") || resolveArtifactPath("graph-animation");
mkdirSync(out, { recursive: true });

const vault = arg("vault") || process.env.BASALT_VAULT_1K;
if (!vault) throw new Error("graph-animation requires --vault <path>");

const mode = (arg("mode") || "time").toLowerCase();
if (mode !== "time" && mode !== "radial") {
  throw new Error("graph-animation --mode must be time or radial");
}

const switched = await retryingCall<{ path: string; switched: boolean }>(
  api,
  "vault_switch",
  { path: vault },
  90_000,
);
check(
  "vault ready",
  switched.switched || typeof switched.path === "string",
  JSON.stringify(switched),
);

const opened = await retryingCall<{ tabId: string; viewType: string }>(
  api,
  "graph_open",
);
check(
  "graph opened",
  typeof opened.tabId === "string" && opened.tabId.length > 0,
  JSON.stringify(opened),
);

// Settle twice: the sim's alpha and a stable node count, so a data load that
// lands after the first settle cannot mask the animation's own node growth.
let settled: GraphState = { open: false };
let lastCount = -1;
let stableSince = Date.now();
const settleDeadline = Date.now() + 120_000;
for (;;) {
  settled = await retryingCall<GraphState>(api, "graph_state");
  const valid =
    settled.open &&
    (settled.nodeCount ?? 0) >= 500 &&
    (settled.settled === true || (settled.alpha ?? 1) <= 0.002);
  if (settled.nodeCount !== lastCount) {
    lastCount = settled.nodeCount ?? 0;
    stableSince = Date.now();
  }
  if (valid && Date.now() - stableSince >= 2_000) break;
  if (Date.now() > settleDeadline) break;
  await delay(250);
}
check(
  "settled full graph",
  settled.open === true &&
    (settled.nodeCount ?? 0) >= 500 &&
    (settled.settled === true || (settled.alpha ?? 1) <= 0.002),
  JSON.stringify(settled),
);
check(
  "finite camera",
  !!settled.view &&
    [settled.view.scale, settled.view.ox, settled.view.oy].every(Number.isFinite),
  JSON.stringify(settled.view),
);

const refit = await retryingCall<{ refit: boolean }>(api, "graph_refit");
check("camera refit", refit.refit === true, JSON.stringify(refit));
await delay(300);

const before = await retryingCall<GraphState>(api, "graph_state", {
  sample: SAMPLE,
});
check(
  "pre-animation sample",
  (before.sample?.length ?? 0) > 0,
  `${before.sample?.length ?? 0} sampled`,
);

const startedShot = await captureWindow(api.cdp, join(out, "before.png"), 1);
check("before screenshot", startedShot.bytes > 10_000, `${startedShot.bytes} B`);

// `frame_probe`'s press action runs the command without opening a palette.
await retryingCall(api, "frame_probe", {
  surface: "app",
  action: mode === "radial" ? "press:graph:animate:radial" : "press:graph:animate",
  ms: 120,
});
const first = await retryingCall<GraphState>(api, "graph_state", {
  sample: 500,
  revealed: true,
});
const revealed = (first.sample ?? []).filter((node) => node.alpha > 0);
const paths = revealed.map((node) => node.path);
check(
  "animation started with nodes",
  paths.length > 0,
  `${paths.length} revealed`,
);
check(
  "timelapse covers the visible graph",
  (first.progression?.total ?? 0) > 500,
  JSON.stringify(first.progression),
);
check(
  "progression mode matches the request",
  first.progression?.mode === mode,
  JSON.stringify(first.progression),
);

const samples = [first];
for (const wait of [250, 500, 1000]) {
  await delay(wait);
  samples.push(await retryingCall<GraphState>(api, "graph_state", { paths }));
}

if (mode === "radial") {
  const seed = first.progression?.seed;
  check(
    "radial seed reported",
    !!seed && seed.every(Number.isFinite),
    JSON.stringify(first.progression),
  );
  let lastRadius = -1;
  for (let index = 0; index < samples.length; index++) {
    const progress = samples[index].progression;
    const radius = progress?.radius ?? -1;
    check(
      `radial sample ${index}: wavefront advances monotonically`,
      radius >= lastRadius,
      `radius ${radius} after ${lastRadius}`,
    );
    lastRadius = radius;
    if (!seed) continue;
    let outside = 0;
    for (const node of samples[index].sample ?? []) {
      if (node.alpha > 0) {
        const d = Math.hypot(node.x - seed[0], node.y - seed[1]);
        // alpha > 0 implies the front has reached this node: the cursor only
        // consumes notes at or inside the current radius.
        if (d > (progress?.radius ?? 0) + 1e-6) outside++;
      }
    }
    check(
      `radial sample ${index}: nothing visible beyond the front`,
      outside === 0,
      `${outside} visible nodes sit outside radius ${radius}`,
    );
  }
}

await delay(8_000);
const midShot = await captureWindow(api.cdp, join(out, "mid.png"), 1);
check("mid screenshot", midShot.bytes > 10_000, `${midShot.bytes} B`);

// Track the same paths: position drift is the measured animation quality.
const firstByPath = new Map(first.sample?.map((node) => [node.path, node]) ?? []);
for (let index = 1; index < samples.length; index++) {
  const sample = samples[index].sample ?? [];
  const sampleByPath = new Map(sample.map((node) => [node.path, node]));
  let maxDrift = 0;
  let missing = 0;
  for (const path of paths) {
    const a = firstByPath.get(path);
    const b = sampleByPath.get(path);
    if (!a || !b) {
      missing++;
      continue;
    }
    maxDrift = Math.max(
      maxDrift,
      Math.hypot(b.screenX - a.screenX, b.screenY - a.screenY),
    );
  }
  check(
    `sample ${index}: all tracked nodes active`,
    missing === 0,
    `${missing}/${paths.length} missing from the active map`,
  );
  check(
    `sample ${index}: tracked screen positions stable`,
    maxDrift <= POSITION_TOLERANCE_PX,
    `max drift ${maxDrift.toFixed(2)}px (tolerance ${POSITION_TOLERANCE_PX}px)`,
  );
}

const camera = samples.map((state) => state.view);
check(
  "camera fixed through the animation",
  camera.every(
    (view) =>
      !!view &&
      view.scale === (camera[0]?.scale ?? Number.NaN) &&
      view.ox === (camera[0]?.ox ?? Number.NaN) &&
      view.oy === (camera[0]?.oy ?? Number.NaN),
  ),
  JSON.stringify(camera),
);

const last = samples[samples.length - 1];
check(
  "reveal fades in (0 < alpha < 1 while animating)",
  (first.sample ?? []).some((node) => node.alpha < 0.999) &&
    (last.sample ?? []).every((node) => node.alpha > 0 && node.alpha <= 1),
  `first ${JSON.stringify(first.sample?.slice(0, 2) ?? [])} · last ${JSON.stringify(last.sample?.slice(0, 2) ?? [])}`,
);

writeFileSync(
  join(out, "report.json"),
  JSON.stringify(
    {
      vault,
      paths,
      states: samples,
      screenshots: [startedShot.path, midShot.path],
    },
    null,
    2,
  ),
);

for (let index = 0; index < samples.length; index++) {
  const state = samples[index];
  console.log(
    `sample ${index}: ${state.nodeCount ?? "?"} nodes · alpha ${state.alpha ?? "?"} · ` +
      `sampled ${state.sample?.length ?? 0}/${paths.length}`,
  );
}
console.log(`wrote ${join(out, "report.json")}`);

process.exitCode = report("graph.animation", Date.now() - started);
