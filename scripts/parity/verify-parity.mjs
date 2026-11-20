import { existsSync, readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, "../..");

const obsidianWasmPath =
  process.env.OBSIDIAN_SIM_WASM ||
  "/home/pranav/Projects/obsidian-bundle/raw/sim.wasm";
const rustWasmPath = resolve(root, "apps/desktop/src/renderer/features/graph/components/graph_sim.wasm");

console.log("============================================================");
console.log("   BASALT GRAPH ENGINE — DIFFERENTIAL PARITY TEST HARNESS   ");
console.log("============================================================");

if (!existsSync(obsidianWasmPath)) {
  console.warn(
    `[WARN] External reference sim.wasm not found at "${obsidianWasmPath}".\nSet OBSIDIAN_SIM_WASM=/path/to/sim.wasm to run differential parity test.`,
  );
  process.exit(0);
}

// 1. Load Obsidian sim.wasm
const obBytes = readFileSync(obsidianWasmPath);
const obModule = new WebAssembly.Module(obBytes);
const obInstance = new WebAssembly.Instance(obModule, {
  env: {
    abort: () => { throw new Error("Obsidian WASM aborted"); },
    clog: () => {},
    flog: () => {},
  },
});
const ob = obInstance.exports;

// 2. Load Basalt Rust graph_sim.wasm
const rustBytes = readFileSync(rustWasmPath);
const rustModule = new WebAssembly.Module(rustBytes);
const rustInstance = new WebAssembly.Instance(rustModule, {});
const rust = rustInstance.exports;

function runObsidianSimulation(nodeCount, edgePairs, steps = 50) {
  const edgeCount = Math.floor(edgePairs.length / 2);
  const reqBytes = 13 * nodeCount * 4 + 3 * edgeCount * 4 + 1024;
  if (ob.memory.buffer.byteLength < reqBytes) {
    ob.memory.grow(Math.ceil((reqBytes - ob.memory.buffer.byteLength) / 65536));
  }

  const f32 = new Float32Array(ob.memory.buffer);
  const i32 = new Int32Array(ob.memory.buffer, 20 * nodeCount);

  // Phyllotaxis initialization
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < nodeCount; i++) {
    const r = 20 * Math.sqrt(i + 1);
    const a = i * golden;
    f32[5 * i] = r * Math.cos(a);
    f32[5 * i + 1] = r * Math.sin(a);
    f32[5 * i + 2] = 0;
    f32[5 * i + 3] = 0;
    f32[5 * i + 4] = 1;
  }

  for (let i = 0; i < edgeCount; i++) {
    i32[3 * i] = edgePairs[2 * i];
    i32[3 * i + 1] = edgePairs[2 * i + 1];
    i32[3 * i + 2] = 1;
  }

  ob.init(0, nodeCount, edgeCount);

  let alpha = 1.0;
  for (let s = 0; s < steps; s++) {
    ob.simulate(0, nodeCount, edgeCount, alpha, 0.518, 1.0, 250, -1000, 0.9, 0.5);
    ob.complete(0, nodeCount, 0.6);
    alpha = Math.max(0.005, alpha * 0.985);
  }

  const out = new Float32Array(nodeCount * 2);
  for (let i = 0; i < nodeCount; i++) {
    out[2 * i] = f32[5 * i];
    out[2 * i + 1] = f32[5 * i + 1];
  }
  return out;
}

function runRustSimulation(nodeCount, edgePairs, steps = 50) {
  const edgeCount = Math.floor(edgePairs.length / 2);
  const ptr = rust.graph_alloc_edges(edgeCount);
  new Uint32Array(rust.memory.buffer, ptr, edgePairs.length).set(edgePairs);
  rust.graph_build(nodeCount, ptr, edgeCount);
  rust.graph_set_params(1000, 250, 1.0, 0.518 * 0.5);

  for (let s = 0; s < steps; s++) {
    rust.graph_step();
  }

  const ptrPos = rust.graph_positions_ptr();
  const raw = new Float32Array(rust.memory.buffer, ptrPos, nodeCount * 2);
  return raw.slice();
}

function dist(pos, i, j) {
  const dx = pos[2 * i] - pos[2 * j];
  const dy = pos[2 * i + 1] - pos[2 * j + 1];
  return Math.hypot(dx, dy);
}

function distToCenter(pos, i) {
  return Math.hypot(pos[2 * i], pos[2 * i + 1]);
}

// -------------------------------------------------------------
// TEST SCENARIO 1: 3-Hub Galaxy Network (Excalidraw / DSA test)
// -------------------------------------------------------------
console.log("\n[TEST 1] 3 Major Hubs + Starburst Clusters + Bridges + Orphans");
{
  const edges = [];
  // Hub 0 (Excalidraw-like): 40 leaves (nodes 3..42)
  for (let i = 3; i < 43; i++) edges.push(0, i);
  // Hub 1 (DSA-like): 40 leaves (nodes 43..82)
  for (let i = 43; i < 83; i++) edges.push(1, i);
  // Hub 2 (Clippings-like): 40 leaves (nodes 83..122)
  for (let i = 83; i < 123; i++) edges.push(2, i);
  // Bridge links between hubs
  edges.push(0, 1, 1, 2, 2, 0);
  // Total nodes = 150 (nodes 123..149 are orphans)
  const nodeCount = 150;

  const obPos = runObsidianSimulation(nodeCount, edges, 50);
  const rustPos = runRustSimulation(nodeCount, edges, 50);

  const obH01 = dist(obPos, 0, 1);
  const obH12 = dist(obPos, 1, 2);
  const obH20 = dist(obPos, 2, 0);
  const obAvgHubDist = (obH01 + obH12 + obH20) / 3;

  const rustH01 = dist(rustPos, 0, 1);
  const rustH12 = dist(rustPos, 1, 2);
  const rustH20 = dist(rustPos, 2, 0);
  const rustAvgHubDist = (rustH01 + rustH12 + rustH20) / 3;

  const obHubDistCenter = (distToCenter(obPos, 0) + distToCenter(obPos, 1) + distToCenter(obPos, 2)) / 3;
  const rustHubDistCenter = (distToCenter(rustPos, 0) + distToCenter(rustPos, 1) + distToCenter(rustPos, 2)) / 3;

  console.log(`  Obsidian wasm: Avg Hub Separation = ${obAvgHubDist.toFixed(1)}px | Avg Hub Distance from Center = ${obHubDistCenter.toFixed(1)}px`);
  console.log(`  Basalt Rust:   Avg Hub Separation = ${rustAvgHubDist.toFixed(1)}px | Avg Hub Distance from Center = ${rustHubDistCenter.toFixed(1)}px`);

  const hubRatio = rustAvgHubDist / obAvgHubDist;
  console.log(`  Separation Ratio (Rust / Obsidian): ${(hubRatio * 100).toFixed(1)}%`);
  if (hubRatio < 0.6) {
    console.error(`  ❌ FAIL: Rust hubs are collapsing too close to each other (${(hubRatio * 100).toFixed(1)}% of Obsidian)!`);
  } else {
    console.log(`  ✅ PASS: Hubs maintain healthy constellation separation!`);
  }
}

// -------------------------------------------------------------
// TEST SCENARIO 2: Folder Hierarchy (Show Folders Test)
// -------------------------------------------------------------
console.log("\n[TEST 2] Folder Hierarchy (Show Folders: High Degree Anchors)");
{
  const edges = [];
  // Folder 0 connects to 80 child notes (nodes 2..81)
  for (let i = 2; i < 82; i++) edges.push(0, i);
  // Folder 1 connects to 80 child notes (nodes 82..161)
  for (let i = 82; i < 162; i++) edges.push(1, i);
  // Edge between folders
  edges.push(0, 1);
  const nodeCount = 162;

  const obPos = runObsidianSimulation(nodeCount, edges, 50);
  const rustPos = runRustSimulation(nodeCount, edges, 50);

  const obFolderDist = dist(obPos, 0, 1);
  const rustFolderDist = dist(rustPos, 0, 1);

  console.log(`  Obsidian wasm: Folder-to-Folder Distance = ${obFolderDist.toFixed(1)}px`);
  console.log(`  Basalt Rust:   Folder-to-Folder Distance = ${rustFolderDist.toFixed(1)}px`);

  const folderRatio = rustFolderDist / obFolderDist;
  console.log(`  Folder Separation Ratio: ${(folderRatio * 100).toFixed(1)}%`);
  if (folderRatio < 0.6) {
    console.error(`  ❌ FAIL: Rust folders collapsed into a hairball (${(folderRatio * 100).toFixed(1)}% of Obsidian)!`);
  } else {
    console.log(`  ✅ PASS: Folders hold open separate clusters!`);
  }
}
console.log("\n============================================================");
