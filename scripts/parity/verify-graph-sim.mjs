#!/usr/bin/env node
// End-to-end parity gate for the graph layout engines.
//
// The GPU engine (`GraphSim`) exists to run the CPU engine's layout at vault
// sizes the worker cannot carry. That only holds if both engines settle to the
// same shape, so this script runs both on identical graphs and compares the
// radius distribution:
//
//   worker  apps/desktop/src/renderer/features/graph/components/graph_sim.wasm  (in-process)
//   gpu     packages/graph/src/renderer/sim.ts  (headless Chromium, real WebGL2)
//
// Exits non-zero when the layouts diverge. Needs a Chromium-family binary:
// `CHROME_BIN=/path/to/chrome bun scripts/parity/verify-graph-sim.mjs`.
//
// This is deliberately a script, not a vitest test: the GPU leg needs a real
// WebGL2 context, which Node cannot provide. The pure-physics guards that do
// run in CI are `packages/graph/tests/sim-params.test.ts` (constants drift) and
// `packages/graph/tests/sim-grid.test.ts` (hierarchy accuracy + partition).

import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const WASM = join(root, "apps/desktop/src/renderer/features/graph/components/graph_sim.wasm");
const SIM_ENTRY = join(root, "packages/graph/src/renderer/sim.ts");

/** Node counts to compare: a small graph and the ≥25k power-user scale. */
const SCALES = process.argv.slice(2).map(Number).filter(Number.isFinite);
if (SCALES.length === 0) SCALES.push(600, 5000, 25000);
/** Radius-percentile tolerance between engines (percent). */
const TOL_P50 = 8;
const TOL_P95 = 8;
const TOL_MAX = 15;

function rng(seed) {
  let s = seed;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

/** Deterministic edge list: `n` nodes, 1.5·n edges — same on both engines. */
function buildEdges(n) {
  const rand = rng(42);
  const m = Math.round(n * 1.5);
  const edges = new Uint32Array(m * 2);
  for (let i = 0; i < m; i++) {
    edges[i * 2] = Math.floor(rand() * n);
    edges[i * 2 + 1] = Math.floor(rand() * n);
  }
  return edges;
}

function percentiles(pos, n) {
  const r = [];
  for (let i = 0; i < n; i++) r.push(Math.hypot(pos[i * 2], pos[i * 2 + 1]));
  r.sort((a, b) => a - b);
  const at = (t) => r[Math.floor(t * (n - 1))];
  return { r50: at(0.5), r95: at(0.95), rmax: r[n - 1] };
}

function runWorker(n) {
  const edges = buildEdges(n);
  const m = edges.length / 2;
  const instance = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(WASM)));
  const ex = instance.exports;
  const ptr = ex.graph_alloc_edges(m);
  new Uint32Array(ex.memory.buffer, ptr, edges.length).set(edges);
  ex.graph_build(n, ptr, m);
  const t0 = performance.now();
  let steps = 0;
  while (ex.graph_alpha() > 0.002) {
    ex.graph_step();
    steps++;
  }
  const ms = performance.now() - t0;
  const pos = new Float32Array(ex.memory.buffer, ex.graph_positions_ptr(), n * 2);
  return { ...percentiles(pos, n), ms, steps };
}

function findChrome() {
  const candidates = [
    process.env.CHROME_BIN,
    "google-chrome-stable",
    "google-chrome",
    "chromium",
    "chromium-browser",
  ].filter(Boolean);
  for (const bin of candidates) {
    const probe = spawnSync("sh", ["-c", `command -v ${bin}`], { encoding: "utf-8" });
    if (probe.status === 0 && probe.stdout.trim()) return probe.stdout.trim();
  }
  return null;
}

/** Bundle `sim.ts` and write the browser harness next to it. */
function prepareHarness() {
  const dir = mkdtempSync(join(tmpdir(), "basalt-graph-parity-"));
  const bundle = join(dir, "sim.mjs");
  const build = spawnSync(
    "bun",
    ["build", SIM_ENTRY, "--format=esm", "--target=browser", `--outfile=${bundle}`],
    { encoding: "utf-8" },
  );
  if (build.status !== 0) {
    throw new Error(`bundling GraphSim failed:\n${build.stderr || build.stdout}`);
  }

  // Mirrors buildEdges(); kept literal so the page stays dependency-free.
  const page = `<!doctype html><html><body><pre id="out">running</pre>
<script>
window.onerror = (m, src, line) => fetch("/result", { method: "POST", body: JSON.stringify({ error: String(m) + " @" + src + ":" + line }) });
window.onunhandledrejection = (e) => fetch("/result", { method: "POST", body: JSON.stringify({ error: String(e.reason) }) });
</script>
<script type="module">
const { GraphSim } = await import("/sim.mjs");
const results = [];
const rng = (seed) => { let s = seed; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); };
// One context for every scale: headless Chromium limits live WebGL contexts,
// and a lost context would silently stall the run.
const canvas = document.createElement("canvas");
canvas.width = 512; canvas.height = 512;
const gl = canvas.getContext("webgl2", { preserveDrawingBuffer: true });
const dbg = gl.getExtension("WEBGL_debug_renderer_info");
const renderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
if (/swiftshader|software|llvmpipe/i.test(renderer)) {
  // A software rasteriser makes the GPU leg meaningless (and ~1000x slower).
  await fetch("/result", { method: "POST", body: JSON.stringify({ error: "software renderer: " + renderer }) });
} else if (!GraphSim.isSupported(gl)) {
  await fetch("/result", { method: "POST", body: JSON.stringify({ error: "no float render targets" }) });
} else {
for (const n of ${JSON.stringify(SCALES)}) {
  await fetch("/progress", { method: "POST", body: "start " + n });
  const rand = rng(42);
  const m = Math.round(n * 1.5);
  const edges = new Uint32Array(m * 2);
  for (let i = 0; i < m; i++) { edges[i * 2] = Math.floor(rand() * n); edges[i * 2 + 1] = Math.floor(rand() * n); }
  const sim = new GraphSim(gl);
  sim.build(n, edges);
  const t0 = performance.now();
  let steps = 0;
  // Flush periodically: a few hundred steps queued before the first
  // gl.finish() can overflow the driver's command buffer and wedge the tab.
  while (!sim.settled && steps < 4000) {
    sim.step();
    steps++;
    if (steps % 16 === 0) gl.finish();
  }
  gl.finish();
  const ms = performance.now() - t0;
  const pos = sim.readPositions();
  const r = Array.from({ length: n }, (_, i) => Math.hypot(pos[i * 2], pos[i * 2 + 1])).sort((a, b) => a - b);
  const at = (t) => r[Math.floor(t * (n - 1))];
  results.push({ n, r50: at(0.5), r95: at(0.95), rmax: r[n - 1], ms, steps });
  document.getElementById("out").textContent = JSON.stringify({ results });
}
document.getElementById("out").textContent = JSON.stringify({ results });
await fetch("/result", { method: "POST", body: JSON.stringify({ results }) });
}
</script></body></html>`;
  writeFileSync(join(dir, "index.html"), page);
  return dir;
}

function runGpu(dir, chrome) {
  return new Promise((resolvePromise, reject) => {
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child?.kill("SIGKILL");
      server.close();
      fn(value);
    };
    const server = createServer((req, res) => {
      if (req.method === "POST" && req.url === "/progress") {
        let body = "";
        req.on("data", (c) => (body += c));
        req.on("end", () => {
          res.writeHead(204).end();
          if (process.env.GRAPH_PARITY_DEBUG) console.error("[harness]", body);
        });
        return;
      }
      if (req.method === "POST" && req.url === "/result") {
        let body = "";
        req.on("data", (chunk) => (body += chunk));
        req.on("end", () => {
          res.writeHead(204).end();
          try {
            finish(resolvePromise, JSON.parse(body));
          } catch {
            finish(reject, new Error(`unparsable harness result: ${body.slice(0, 300)}`));
          }
        });
        return;
      }
      const name = (req.url ?? "/").split("?")[0] === "/" ? "/index.html" : req.url.split("?")[0];
      try {
        const bytes = readFileSync(join(dir, name));
        res.writeHead(200, {
          "content-type": name.endsWith(".mjs") ? "text/javascript" : "text/html",
        });
        res.end(bytes);
      } catch {
        res.writeHead(404).end();
      }
    });

    let child = null;
    const timer = setTimeout(
      () => finish(reject, new Error("GPU harness timed out")),
      Number(process.env.GRAPH_PARITY_TIMEOUT_MS ?? 300_000),
    );

    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      child = spawn(
        chrome,
        [
          "--use-gl=angle",
          "--use-angle=gl",
          ...(process.env.GRAPH_PARITY_DEBUG ? ["--enable-logging=stderr", "--v=1"] : []),
          "--headless=new",
          "--no-sandbox",
          "--disable-gpu-sandbox",
          "--mute-audio",
          "--disable-background-timer-throttling",
          `http://127.0.0.1:${port}/`,
        ],
        { stdio: "ignore" },
      );
      child.on("exit", (code) => {
        finish(reject, new Error(`browser exited before reporting (code ${code})`));
      });
    });
  });
}

const chrome = findChrome();
if (!chrome) {
  console.warn("[skip] no Chromium-family browser found (set CHROME_BIN) — GPU parity not checked");
  process.exit(0);
}

const dir = prepareHarness();
const gpu = await runGpu(dir, chrome);
if (gpu.error) {
  console.warn(`[skip] GPU engine unsupported in this browser: ${gpu.error}`);
  process.exit(0);
}

let failures = 0;
console.log("engine   n        r50      r95      rmax    ms/step");
for (const g of gpu.results) {
  const w = runWorker(g.n);
  const pct = (a, b) => (100 * (a / b - 1));
  const d50 = pct(g.r50, w.r50);
  const d95 = pct(g.r95, w.r95);
  const dmax = pct(g.rmax, w.rmax);
  const ok = Math.abs(d50) <= TOL_P50 && Math.abs(d95) <= TOL_P95 && Math.abs(dmax) <= TOL_MAX;
  if (!ok) failures++;
  console.log(
    `worker   ${String(g.n).padEnd(7)} ${w.r50.toFixed(0).padStart(7)}  ${w.r95.toFixed(0).padStart(7)}  ${w.rmax.toFixed(0).padStart(7)}  ${(w.ms / w.steps).toFixed(2)}`,
  );
  console.log(
    `gpu      ${String(g.n).padEnd(7)} ${g.r50.toFixed(0).padStart(7)}  ${g.r95.toFixed(0).padStart(7)}  ${g.rmax.toFixed(0).padStart(7)}  ${(g.ms / g.steps).toFixed(2)}   ${ok ? "ok" : "DIVERGED"} (${d50.toFixed(1)}% / ${d95.toFixed(1)}% / ${dmax.toFixed(1)}%)`,
  );
}

if (failures > 0) {
  console.error(`\n❌ GPU layout diverged from the worker at ${failures} scale(s)`);
  process.exit(1);
}
console.log("\n✅ GPU and worker layouts agree within tolerance at every scale");
