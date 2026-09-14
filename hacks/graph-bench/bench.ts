import { GraphRenderer } from "../../packages/graph/src/index";

const W = 1200;
const H = 800;
const N = 25_000;
const E = 100_000;

// --- Generate synthetic 25k graph data --------------------------------
const positions = new Float32Array(N * 2);
const colors = new Float32Array(N * 3);
const sizes = new Float32Array(N);
const flags = new Float32Array(N);
const edges = new Uint32Array(E * 2);
const weights = new Float32Array(E);
const edgeFlags = new Float32Array(E);

// Phyllotaxis seeding (stable, no two nodes overlap)
for (let i = 0; i < N; i++) {
  const r = 100 * Math.sqrt(i);
  const theta = i * Math.PI * (3 - Math.sqrt(5));
  positions[i * 2] = r * Math.cos(theta);
  positions[i * 2 + 1] = r * Math.sin(theta);
  colors[i * 3] = (i % 7) / 6;
  colors[i * 3 + 1] = ((i * 3) % 5) / 4;
  colors[i * 3 + 2] = ((i * 7) % 3) / 2;
  sizes[i] = 2.6 + Math.min(20, Math.sqrt((i % 50) / 50) * 18);
}
// Random edges (some clustering via power-law)
for (let e = 0; e < E; e++) {
  const u =
    e < E / 2
      ? Math.floor(Math.random() * N)
      : Math.floor(Math.pow(Math.random(), 1.8) * N);
  let v = Math.floor(Math.random() * N);
  if (v === u) v = (v + 1) % N;
  edges[e * 2] = u;
  edges[e * 2 + 1] = v;
  weights[e] = Math.random() * 3 + 0.5;
}

const canvas = document.getElementById("c") as HTMLCanvasElement;
canvas.width = W * devicePixelRatio;
canvas.height = H * devicePixelRatio;
canvas.style.width = W + "px";
canvas.style.height = H + "px";

const renderer = new GraphRenderer(canvas);
renderer.resize(W, H, devicePixelRatio);
renderer.setPositions(positions);
renderer.setColors(colors);
renderer.setSizes(sizes);
renderer.setEdges(edges, E);
renderer.setEdgeWeights(weights);
renderer.setFlags(flags);
renderer.setEdgeFlags(edgeFlags);
renderer.render();

const FRAMES = 50;
const times: number[] = [];
let frame = 0;

function tick() {
  // Perturb positions so the frame stays dirty (simulates physics ticks).
  for (let i = 0; i < N; i++) {
    positions[i * 2] += (Math.random() - 0.5) * 0.1;
    positions[i * 2 + 1] += (Math.random() - 0.5) * 0.1;
  }
  const t0 = performance.now();
  renderer.setPositions(positions);
  renderer.render();
  const dt = performance.now() - t0;
  times.push(dt);
  frame++;
  if (frame < FRAMES) {
    requestAnimationFrame(tick);
  } else {
    times.sort((a, b) => a - b);
    const avg = times.reduce((s, v) => s + v, 0) / times.length;
    const p50 = times[Math.floor(times.length * 0.5)];
    const p95 = times[Math.floor(times.length * 0.95)];
    const p99 = times[Math.floor(times.length * 0.99)];
    const max = times[times.length - 1];
    const fps = 1000 / avg;
    const out = [
      `N=${N}  E=${E}  frames=${FRAMES}`,
      `avg=${avg.toFixed(2)}ms  fps=${fps.toFixed(1)}`,
      `p50=${p50.toFixed(2)}  p95=${p95.toFixed(2)}  p99=${p99.toFixed(2)}  max=${max.toFixed(2)}`,
    ].join("\n");
    console.log(out);
    const el = document.getElementById("out");
    if (el) el.textContent = out;
    renderer.dispose();
  }
}
requestAnimationFrame(tick);