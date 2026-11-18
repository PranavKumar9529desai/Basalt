// Correctness of the GPU repulsion approximation.
//
// `GraphSim` cannot walk a quadtree (no compute shaders, SSBOs or atomics in
// WebGL2), so it approximates the same Barnes-Hut sum over a uniform cell
// hierarchy: a depth-first descent that treats a cell as one point mass at its
// centre of mass once it subtends a small enough angle, and refines into its
// four children otherwise. The physics is only right if that aggregated sum
// tracks the exact all-pairs sum, which is what this test pins — along with the
// partition invariant (every other body counted exactly once), the bug class
// that per-level "ring" gathers fall into.
//
// The model below mirrors `FRAG_SIM_INTEGRATE` step for step (DFS with the
// theta opening test, self removed from the own cell, 1/d kernel).

import { describe, expect, it } from "vitest";

import {
  COLLISION_RADIUS,
  DISTANCE_MIN_SQUARED,
  GRID_WIDTH,
  PYRAMID_LEVELS,
  THETA_SQUARED,
} from "../src/renderer/sim-params";

const REPULSION = 1000;

interface Vec2 {
  x: number;
  y: number;
}

/** Exact all-pairs repulsion, the reference the hierarchy is measured against. */
function exactRepulsion(pos: Vec2[]): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i < pos.length; i++) {
    let fx = 0;
    let fy = 0;
    for (let j = 0; j < pos.length; j++) {
      if (i === j) continue;
      const dx = pos[i].x - pos[j].x;
      const dy = pos[i].y - pos[j].y;
      const rawD2 = dx * dx + dy * dy;
      const d2 =
        rawD2 < DISTANCE_MIN_SQUARED
          ? Math.sqrt(DISTANCE_MIN_SQUARED * Math.max(rawD2, 1e-6))
          : rawD2;
      const inv = REPULSION / d2;
      fx += inv * dx;
      fy += inv * dy;
    }
    out.push({ x: fx, y: fy });
  }
  return out;
}

/** The shader's approximation: depth-first Barnes-Hut over the cell grid. */
function gridRepulsion(pos: Vec2[], countedMass?: Float64Array): Vec2[] {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pos) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  const padX = Math.max(COLLISION_RADIUS, (maxX - minX) * 0.02);
  const padY = Math.max(COLLISION_RADIUS, (maxY - minY) * 0.02);
  const bboxMin = { x: minX - padX, y: minY - padY };
  const bboxSize = {
    x: Math.max(maxX - minX + 2 * padX, 2 * COLLISION_RADIUS),
    y: Math.max(maxY - minY + 2 * padY, 2 * COLLISION_RADIUS),
  };

  // Level 0 cells: mass and mass-weighted position sums.
  const g = GRID_WIDTH;
  const mass = new Float64Array(g * g);
  const sumX = new Float64Array(g * g);
  const sumY = new Float64Array(g * g);
  const cellW = bboxSize.x / g;
  const cellH = bboxSize.y / g;
  const cellOf = (p: Vec2) => {
    const cx = Math.min(g - 1, Math.max(0, Math.floor((p.x - bboxMin.x) / cellW)));
    const cy = Math.min(g - 1, Math.max(0, Math.floor((p.y - bboxMin.y) / cellH)));
    return { cx, cy };
  };
  for (const p of pos) {
    const { cx, cy } = cellOf(p);
    const k = cy * g + cx;
    mass[k] += 1;
    sumX[k] += p.x;
    sumY[k] += p.y;
  }

  // Coarser levels: sum of the 2x2 children.
  const levels: { w: number; h: number; mass: Float64Array; sumX: Float64Array; sumY: Float64Array }[] = [
    { w: g, h: g, mass, sumX, sumY },
  ];
  while (levels[levels.length - 1].w > 2 || levels[levels.length - 1].h > 2) {
    if (levels.length >= PYRAMID_LEVELS) break;
    const prev = levels[levels.length - 1];
    const w = Math.max(1, prev.w >> 1);
    const h = Math.max(1, prev.h >> 1);
    const m = new Float64Array(w * h);
    const sx = new Float64Array(w * h);
    const sy = new Float64Array(w * h);
    for (let y = 0; y < prev.h; y++) {
      for (let x = 0; x < prev.w; x++) {
        const src = y * prev.w + x;
        const dst = Math.min(h - 1, y >> 1) * w + Math.min(w - 1, x >> 1);
        m[dst] += prev.mass[src];
        sx[dst] += prev.sumX[src];
        sy[dst] += prev.sumY[src];
      }
    }
    levels.push({ w, h, mass: m, sumX: sx, sumY: sy });
  }

  // Cells per level, coarsest last: level k has GRID_WIDTH >> k cells per axis.
  const gridFor = (level: number) => Math.max(1, GRID_WIDTH >> level);

  const out: Vec2[] = [];
  for (let body = 0; body < pos.length; body++) {
    const p = pos[body];
    let fx = 0;
    let fy = 0;
    let counted = 0;

    const own0x = Math.min(g - 1, Math.max(0, Math.floor((p.x - bboxMin.x) / cellW)));
    const own0y = Math.min(g - 1, Math.max(0, Math.floor((p.y - bboxMin.y) / cellH)));

    const rootLevel = levels.length - 1;
    const rootGrid = gridFor(rootLevel);
    type Cand = { level: number; cx: number; cy: number };
    const stack: Cand[] = [];
    for (let y = 0; y < Math.min(2, rootGrid); y++) {
      for (let x = 0; x < Math.min(2, rootGrid); x++) stack.push({ level: rootLevel, cx: x, cy: y });
    }

    let guard = 0;
    while (stack.length > 0 && guard < 512) {
      guard++;
      const { level, cx, cy } = stack.pop()!;
      const grid = gridFor(level);
      const lv = levels[level];
      const cw = bboxSize.x / lv.w;
      const ch = bboxSize.y / lv.h;
      const idx = cy * lv.w + cx;
      if (idx >= lv.mass.length) continue;
      let m = lv.mass[idx];
      let sx = lv.sumX[idx];
      let sy = lv.sumY[idx];
      const isSelf = level === 0 && cx === own0x && cy === own0y;
      if (isSelf) {
        m -= 1;
        sx -= p.x;
        sy -= p.y;
      }
      if (m <= 0) continue;
      const ddx = p.x - sx / m;
      const ddy = p.y - sy / m;
      const rawD2 = ddx * ddx + ddy * ddy;
      const d2 =
        rawD2 < DISTANCE_MIN_SQUARED
          ? Math.sqrt(DISTANCE_MIN_SQUARED * Math.max(rawD2, 1e-6))
          : rawD2;
      const size = Math.max(cw, ch);
      if (level === 0 || size * size < THETA_SQUARED * rawD2) {
        counted += m;
        const inv = (REPULSION * m) / d2;
        fx += inv * ddx;
        fy += inv * ddy;
      } else {
        for (let oy = 0; oy < 2; oy++) {
          for (let ox = 0; ox < 2; ox++) stack.push({ level: level - 1, cx: cx * 2 + ox, cy: cy * 2 + oy });
        }
      }
      void grid;
    }

    if (countedMass) countedMass[body] = counted;
    out.push({ x: fx, y: fy });
  }
  return out;
}

/** Deterministic phyllotaxis scatter — the same seed both engines start from. */
function seed(n: number): Vec2[] {
  const golden = Math.PI * (3 - Math.sqrt(5));
  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const r = 20 * Math.sqrt(i + 1);
    const a = i * golden;
    out.push({ x: r * Math.cos(a), y: r * Math.sin(a) });
  }
  return out;
}

function medianRatio(approx: Vec2[], exact: Vec2[]): number {
  const ratios = approx
    .map((a, i) => Math.hypot(a.x, a.y) / Math.hypot(exact[i].x, exact[i].y))
    .sort((a, b) => a - b);
  return ratios[Math.floor(ratios.length / 2)];
}

describe("grid Barnes-Hut approximation", () => {
  it("tracks the exact all-pairs repulsion", () => {
    const pos = seed(400);
    const ratio = medianRatio(gridRepulsion(pos), exactRepulsion(pos));
    // 1.0 = exact. Drifting outside the window means the traversal no longer
    // reproduces the reference force field (wrong kernel, dropped refinement,
    // or an opening test that accepts cells it should split).
    expect(ratio).toBeGreaterThan(0.85);
    expect(ratio).toBeLessThan(1.15);
  });

  it("keeps the approximation stable as the graph grows", () => {
    const ratio = medianRatio(gridRepulsion(seed(1500)), exactRepulsion(seed(1500)));
    expect(ratio).toBeGreaterThan(0.85);
    expect(ratio).toBeLessThan(1.15);
  });

  it("counts every other body exactly once", () => {
    // The ring walk must partition the other bodies: one cell per body, at the
    // level where the body leaves the walker's own cell. A dropped cell shows
    // up as a missing mass, a refinement bug as double counting — both are
    // invisible in the radius metrics but wrong at every step.
    const pos = seed(300);
    const counted = new Float64Array(pos.length);
    gridRepulsion(pos, counted);
    for (let i = 0; i < pos.length; i++) {
      expect(counted[i]).toBeCloseTo(pos.length - 1, 6);
    }
  });
});
