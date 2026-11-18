// Physics constants for the GPU force simulation.
//
// This file is a MIRROR of the CPU engine's constants. The CPU engine
// (`crates/basalt-graph`) is the reference: both engines share the same force
// laws, and every number here is pinned to a value parsed out of the Rust
// sources by `tests/sim-params.test.ts`. Changing a Rust constant without
// updating this file (or the reverse) fails that test — that is the point.
// The CPU evaluates a link pass sequentially; the GPU evaluates the same
// impulses in parallel, which is the documented divergence.
//
// Sources:
//   crates/basalt-graph/src/graph_layout/params.rs   (`GraphParams::default`)
//   crates/basalt-graph/src/graph_layout/force_graph.rs (cooling, seed radius)
//   crates/basalt-graph/src/graph_layout/collision.rs (radius/strength)
//
// Kernel: the repulsion acceleration on body i from a cell of mass m at
// distance d is `repulsion * m * delta / l`, where `l = sqrt(900 * d^2)` inside
// 30 units and `d^2` outside — d3's `distanceMin(30)` near-field force cap
// (`S / 30`), exactly `QuadTree::repulsion_at`.

export interface GraphSimParams {
  /** Coulomb-style repulsion strength (Rust `repulsion`). */
  repulsion: number;
  /** Edge spring rest length (Rust `spring_length`). */
  springLength: number;
  /** Edge spring stiffness (Rust `spring_strength`). */
  springStrength: number;
  /** Pull toward `center` (Rust `gravity`). */
  gravity: number;
  /** d3 `velocityDecay`: the share of velocity removed per step. */
  velocityDecay: number;
  /** Fixed integration timestep (Rust `dt`). */
  dt: number;
  /** World-space point the graph is pulled toward (Rust `center`). */
  center: [number, number];
}

export const DEFAULT_SIM_PARAMS: GraphSimParams = {
  repulsion: 1000.0,
  springLength: 250.0,
  springStrength: 1.0,
  gravity: 0.1,
  velocityDecay: 0.6,
  dt: 1.0,
  center: [0, 0],
};

/** Cooling factor per step (`force_graph.rs` ALPHA_DECAY). */
export const ALPHA_DECAY = 0.9772372;
/** Floor the cooling factor decays to (`force_graph.rs` ALPHA_MIN). */
export const ALPHA_MIN = 0.001;
/**
 * The worker stops ticking below this alpha (`graphWorker.ts`), so the GPU
 * engine stops at the same point — otherwise it would keep integrating for
 * hundreds of extra steps with almost no force and drift away from the
 * CPU layout.
 */
export const STOP_ALPHA = 0.002;
/** Synchronous pre-simulation ticks before first paint (`graphWorker.ts`). */
export const WARMUP_STEPS = 15;

/** Seed spiral step: `r = 20 * sqrt(i + 1)` (`ForceGraph::new`). */
export const SEED_RADIUS_STEP = 20;

/** Collision radius sum in world units (`collision.rs`: 60 per body). */
export const COLLISION_RADIUS = 120;
/** Per-body separation gain (`collision.rs`: `overlap / dist * 0.25`). */
export const COLLISION_STRENGTH = 0.25;

/** d3-force `forceManyBody().distanceMin(30)` in world units. */
export const DISTANCE_MIN = 30;
/** Squared `DISTANCE_MIN`, used by the repulsion kernels. */
export const DISTANCE_MIN_SQUARED = DISTANCE_MIN * DISTANCE_MIN;

/** Base grid width of the repulsion cell hierarchy (power of two). */
export const GRID_WIDTH = 256;
/** Cell levels: 256 -> 2 cells per axis, the coarsest level a traversal starts from. */
export const PYRAMID_LEVELS = 8;
/** Collision field resolution (linear kernel, so it is additive-safe). */
export const COLLISION_SIZE = 512;

/**
 * Barnes-Hut opening angle (`size^2 < theta^2 * d^2` before a cell may be
 * treated as one point mass). 0.9 matches the reference layout kernel; the CPU
 * engine runs a coarser 2.0, which is why its own approximation is looser.
 */
const THETA = 0.9;
/** `THETA^2`, precomputed for the shader. */
export const THETA_SQUARED = THETA * THETA;

