// Headless proof: load a wasm artifact directly (no browser/host) and drive the
// C-ABI surface the web worker uses. Verifies the Rust -> wasm -> JS path for
// both build modes:
//  - graph_seed: synthetic graph generated in wasm (fallback path)
//  - graph_build: real graph ingested as edges (get_graph path)
//
// By default it loads the COMMITTED artifact (the file the app actually ships);
// pass a path as argv[2] to check a different one.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const COMMITTED_ARTIFACT = fileURLToPath(
  new URL(
    "../../../apps/desktop/src/renderer/features/graph/components/graph_sim.wasm",
    import.meta.url,
  ),
);
// The committed artifact MUST be the SIMD128 build: a scalar rebuild silently
// replacing graph_sim.wasm makes every layout measurement measure the wrong
// binary. The flag lives in .cargo/config.toml; this is the guard, and
// scripts/build/build-graph-wasm.sh runs it on every build.
const wasmPath = process.argv[2] ?? COMMITTED_ARTIFACT;
const bytes = readFileSync(wasmPath);
const { instance } = await WebAssembly.instantiate(bytes, {});
const e = instance.exports;

if (e.graph_wasm_simd() !== 1) {
  throw new Error(
    `${wasmPath} was built without -C target-feature=+simd128 — rebuild with \`bun run build:wasm\``,
  );
}
console.log(`[artifact] ${wasmPath} — simd128 build confirmed`);

function readPositions(nodeCount) {
  return new Float32Array(e.memory.buffer, e.graph_positions_ptr(), nodeCount * 2);
}

function assertFiniteAndMoving(label, before, after) {
  let finite = true;
  let moved = 0;
  for (let i = 0; i < after.length; i++) {
    if (!Number.isFinite(after[i])) finite = false;
    if (Math.abs(after[i] - before[i]) > 1e-3) moved++;
  }
  console.log(`  ${label}: finite=${finite} moved=${moved}/${after.length}`);
  if (!finite) throw new Error(`${label}: non-finite positions`);
  if (moved < after.length * 0.5) throw new Error(`${label}: positions did not move`);
}

// --- Mode 1: synthetic graph (graph_seed) ---
{
  const N = 2000;
  e.graph_seed(N, 3, 1);
  console.log(`[seed] node_count=${e.graph_node_count()} edge_count=${e.graph_edge_count()}`);
  if (e.graph_node_count() !== N) throw new Error("seed: wrong node count");
  const before = readPositions(N).slice();
  for (let i = 0; i < 60; i++) e.graph_step();
  assertFiniteAndMoving("seed", before, readPositions(N));
}

// --- Mode 2: real graph ingested as edges (graph_build) ---
{
  const N = 6;
  // hexagon + chord
  const edgePairs = [0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 0, 0, 3];
  const cap = edgePairs.length / 2;
  const ptr = e.graph_alloc_edges(cap);
  new Uint32Array(e.memory.buffer, ptr, edgePairs.length).set(edgePairs);
  e.graph_build(N, ptr, cap);
  console.log(`[build] node_count=${e.graph_node_count()} edge_count=${e.graph_edge_count()}`);
  if (e.graph_node_count() !== N) throw new Error("build: wrong node count");
  if (e.graph_edge_count() !== cap) throw new Error("build: wrong edge count");
  const before = readPositions(N).slice();
  for (let i = 0; i < 60; i++) e.graph_step();
  assertFiniteAndMoving("build", before, readPositions(N));
}
  // --- Mode 3: dynamic params update and unpin ---
  const N3 = e.graph_node_count();
  e.graph_set_params(2000, 300, 1.5, 0.01);
  e.graph_set_position(0, 100, 100);
  e.graph_step();
  const p0 = readPositions(N3);
  if (Math.abs(p0[0] - 100) > 1e-3 || Math.abs(p0[1] - 100) > 1e-3) {
    throw new Error("pin: node 0 was not held at (100, 100)");
  }
  e.graph_unpin();
  for (let i = 0; i < 30; i++) e.graph_step();
  const p1 = readPositions(N3);
  console.log(`  unpin & params: node 0 settled to (${p1[0].toFixed(2)}, ${p1[1].toFixed(2)})`);

// --- Mode 4: 25k-node budgeted phase-split step (ADR-0140 decisions 30/33) ---
// A full 25k step costs ~47ms idle (measured on the committed artifact) —
// far over a 16ms frame. The worker therefore ticks `graph_step_budgeted`
// with a work-item budget; alpha decays once per completed step, so ticked
// physics must be bit-identical to a whole `graph_step`. Assertions:
//  - the step actually splits (ticks > 1 at this budget),
//  - median tick stays within the frame-budget allowance (median, not max:
//    un-splittable chunk phases — tree reorder, collision, integrate — are
//    the long tail and vary with machine load),
//  - ticked result === whole-step result, exactly,
//  - zero Barnes-Hut subtree drops at the 256-entry stack bound.
{
  const N = 25000;
  const BUDGET_ITEMS = 2000;
  const TICK_MEDIAN_BUDGET_MS = 8;

  e.graph_seed(N, 3, 1);
  if (e.graph_node_count() !== N) throw new Error("25k: wrong node count");
  for (let i = 0; i < 3; i++) e.graph_step();

  // Whole-step reference from a freshly seeded (deterministic) state.
  e.graph_seed(N, 3, 1);
  const seeded = readPositions(N).slice();
  const alphaBefore = e.graph_alpha();
  e.graph_step();
  const whole = readPositions(N).slice();
  const alphaAfterWhole = e.graph_alpha();

  // Same seeded state, driven only by budgeted ticks.
  e.graph_seed(N, 3, 1);
  e.graph_reset_drops();
  const tickTimes = [];
  let done = 0;
  while (!done) {
    const t0 = performance.now();
    done = e.graph_step_budgeted(BUDGET_ITEMS);
    tickTimes.push(performance.now() - t0);
    if (tickTimes.length > 10000) throw new Error("25k: budgeted step never completes");
  }
  const sorted = [...tickTimes].sort((a, b) => a - b);
  const medianTick = sorted[Math.floor(sorted.length / 2)];
  const maxTick = sorted[sorted.length - 1];
  const ticked = readPositions(N);
  let identical = ticked.length === whole.length;
  for (let i = 0; identical && i < whole.length; i++) identical = ticked[i] === whole[i];
  const drops = e.graph_bh_drops();
  console.log(
    `[25k] budget=${BUDGET_ITEMS} ticks=${tickTimes.length} medianTick=${medianTick.toFixed(2)}ms ` +
      `maxTick=${maxTick.toFixed(1)}ms identical=${identical} bhDrops=${drops}`,
  );
  if (tickTimes.length < 2) throw new Error("25k: step did not split across ticks");
  if (medianTick > TICK_MEDIAN_BUDGET_MS) {
    throw new Error(`25k: median tick ${medianTick.toFixed(2)}ms over ${TICK_MEDIAN_BUDGET_MS}ms budget`);
  }
  if (!identical) throw new Error("25k: ticked step diverged from whole step");
  if (Math.abs(e.graph_alpha() - alphaAfterWhole) > 1e-7) {
    throw new Error(`25k: alpha decayed ${alphaBefore} -> ${e.graph_alpha()}, want ${alphaAfterWhole} (once per step)`);
  }
  if (drops !== 0) throw new Error(`25k: ${drops} Barnes-Hut subtrees dropped at stack bound`);
  assertFiniteAndMoving("25k", seeded, readPositions(N).slice());
}

// --- Mode 5: ABI hardening — error codes, finite guards, recovery (ADR §33) ---
{
  const before = readPositions(e.graph_node_count()).slice();
  const nodeCount = e.graph_node_count();

  const expectCode = (label, actual, want) => {
    console.log(`  ${label}: code=${actual} (want ${want})`);
    if (actual !== want) throw new Error(`${label}: got ${actual}, want ${want}`);
  };
  expectCode("set_position(NaN, 0)", e.graph_set_position(0, NaN, 0), 2);
  expectCode("set_position(0, +inf)", e.graph_set_position(0, 0, Infinity), 2);
  expectCode("set_position(nodeCount, ..)", e.graph_set_position(nodeCount, 0, 0), 3);
  expectCode("set_params(NaN, ..)", e.graph_set_params(NaN, 250, 1, 0.1), 2);
  expectCode("set_params(.., -inf)", e.graph_set_params(1000, 250, 1, -Infinity), 2);
  expectCode("set_params(valid)", e.graph_set_params(1000, 250, 1, 0.1), 0);
  expectCode("set_position(valid)", e.graph_set_position(0, before[0], before[1]), 0);

  // Build failures are error codes, not traps, and preserve prior state:
  // wrong edges offset must leave the running graph untouched.
  expectCode("graph_build(bad offset)", e.graph_build(nodeCount, 4, 0), 4);
  if (e.graph_node_count() !== nodeCount) {
    throw new Error("hardening: failed build clobbered existing state");
  }

  // Recovery without rebuild: rejected inputs changed nothing, ticks work.
  const afterRejects = readPositions(nodeCount);
  for (let i = 0; i < afterRejects.length; i++) {
    if (afterRejects[i] !== before[i]) {
      throw new Error("hardening: a rejected input mutated positions");
    }
  }
  for (let i = 0; i < 10; i++) e.graph_step();
  assertFiniteAndMoving("hardening-recovery", before, readPositions(nodeCount));
}

console.log("OK: wasm graph produces finite, evolving positions for both seed and build");
