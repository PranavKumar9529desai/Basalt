// Drift gate between the two force engines.
//
// The CPU engine (`crates/basalt-graph`) is the reference layout: the GPU
// simulation exists only to run it at vaults the CPU worker cannot carry. Both
// must therefore use identical physics constants. Rather than trust a comment,
// this test parses the Rust sources and pins every constant the GPU engine
// mirrors. If someone retunes one engine and forgets the other, this fails —
// which is exactly what happened to `DEFAULT_SIM_PARAMS` during the last
// physics pass (the CPU side was retuned, the GPU side kept pre-parity values
// for gravity, damping, max velocity, dt and the cooling schedule).

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  ALPHA_DECAY,
  ALPHA_MIN,
  COLLISION_GAIN,
  COLLISION_RADIUS,
  DEFAULT_SIM_PARAMS,
  SEED_RADIUS_STEP,
} from "../src/renderer/sim-params";

const graphCrate = fileURLToPath(new URL("../../../crates/basalt-graph/src/graph_layout/", import.meta.url));

function readRust(file: string): string {
  return readFileSync(graphCrate + file, "utf-8");
}

/** `name: <number>` inside the Rust source (f32 suffix tolerated). */
function rustField(source: string, name: string): number {
  const match = new RegExp(`${name}:\\s*(-?[0-9.]+)`).exec(source);
  if (!match) throw new Error(`missing field ${name}`);
  return Number(match[1]);
}

/** `const NAME: f32 = <number>;` in the Rust source. */
function rustConst(source: string, name: string): number {
  const match = new RegExp(`const ${name}:\\s*f32\\s*=\\s*(-?[0-9.]+)`).exec(source);
  if (!match) throw new Error(`missing const ${name}`);
  return Number(match[1]);
}

describe("GPU sim constants match the CPU engine", () => {
  const params = readRust("params.rs");
  const forceGraph = readRust("force_graph.rs");

  it("mirrors GraphParams::default", () => {
    expect(DEFAULT_SIM_PARAMS.repulsion).toBe(rustField(params, "repulsion"));
    expect(DEFAULT_SIM_PARAMS.springLength).toBe(rustField(params, "spring_length"));
    expect(DEFAULT_SIM_PARAMS.springStrength).toBe(rustField(params, "spring_strength"));
    expect(DEFAULT_SIM_PARAMS.gravity).toBe(rustField(params, "gravity"));
    expect(DEFAULT_SIM_PARAMS.damping).toBe(rustField(params, "damping"));
    expect(DEFAULT_SIM_PARAMS.maxVelocity).toBe(rustField(params, "max_velocity"));
    expect(DEFAULT_SIM_PARAMS.dt).toBe(rustField(params, "dt"));
  });

  it("mirrors the cooling schedule", () => {
    expect(ALPHA_DECAY).toBe(rustConst(forceGraph, "ALPHA_DECAY"));
    expect(ALPHA_MIN).toBe(rustConst(forceGraph, "ALPHA_MIN"));
  });

  it("mirrors the seed spiral", () => {
    // ForceGraph::new seeds `r = 20.0 * sqrt(i + 1)`.
    expect(forceGraph).toContain(`${SEED_RADIUS_STEP.toFixed(1)} * ((i + 1) as f32).sqrt()`);
  });

  it("mirrors the short-range separation term", () => {
    const quadtree = readRust("quadtree.rs");
    // Leaf bodies closer than 60 world units get `delta * (60 - d) / d * 8`.
    expect(quadtree).toContain(`(60.0 - dist) / dist`);
    expect(quadtree).toContain(`overlap * 8.0`);
    expect(COLLISION_RADIUS).toBe(60);
    expect(COLLISION_GAIN).toBe(8);
  });
});
