// Drift gate between the two force engines.
//
// The CPU engine (`crates/basalt-graph`) is the reference layout: the GPU
// simulation exists only to run it at vaults the CPU worker cannot carry. Both
// engines share the same constants and force laws; the CPU evaluates the link
// pass sequentially, the GPU in parallel. Rather than trust a comment, this
// test parses the Rust sources and pins every constant the GPU engine mirrors.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  ALPHA_DECAY,
  ALPHA_MIN,
  COLLISION_RADIUS,
  COLLISION_STRENGTH,
  DEFAULT_SIM_PARAMS,
  DISTANCE_MIN,
  DISTANCE_MIN_SQUARED,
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
    expect(DEFAULT_SIM_PARAMS.velocityDecay).toBe(
      rustField(params, "velocity_decay"),
    );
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
    const collision = readRust("collision.rs");
    expect(COLLISION_RADIUS).toBe(rustConst(collision, "COLLISION_RADIUS"));
    expect(COLLISION_STRENGTH).toBe(rustConst(collision, "COLLISION_STRENGTH"));
    expect(collision).toContain("overlap / dist * COLLISION_STRENGTH * alpha");
  });

  it("mirrors d3 forceManyBody distanceMin", () => {
    const quadtree = readRust("quadtree.rs");
    expect(DISTANCE_MIN).toBe(30);
    expect(DISTANCE_MIN_SQUARED).toBe(
      rustConst(quadtree, "DISTANCE_MIN_SQUARED"),
    );
  });
});
