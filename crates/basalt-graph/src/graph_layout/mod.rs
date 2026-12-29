//! Force-directed layout simulation for the graph view.
//!
//! The simulation owns the model-independent physics: a Barnes-Hut quadtree
//! gives O(n log n) repulsion, edges are springs, a weak gravity term keeps the
//! cloud centered, and a fixed-timestep damped symplectic integrator settles it
//! without depending on frame rate. State lives in flat `f32` arrays so the
//! WASM bridge hands the renderer a `Float32Array` with zero copy.
//!
//! Node indices in this module are dense `0..n`; `LayoutGraph::from_note_graph`
//! remaps `basalt-graph`'s sparse arena `NodeId`s to that dense space.
//!
//! Performance note: the quadtree is rebuilt every step (positions move) and is
//! then *reordered into BFS layout* so that a node's four children occupy
//! contiguous slots. Barnes-Hut traversal is otherwise random-access and
//! cache-thrash bound at 25k nodes. The `theta` opening criterion matches the
//! primary Obsidian kernel (`.9`); the previous coarser `2.0` diverged from it.

mod classic;
mod collision;
mod community;
mod force_atlas2;
mod force_graph;
mod layout_graph;
#[cfg(not(target_arch = "wasm32"))]
mod morton;
mod multilevel;
mod par_util;
mod params;
#[cfg(test)]
mod phase1_tests;
mod quadtree;
mod seed;
#[cfg(test)]
mod tests;

pub use community::{detect_communities, CommunityResult};
#[cfg(not(target_arch = "wasm32"))]
pub use force_graph::StepTimings;
pub use force_graph::{ForceGraph, LayoutMode};
pub use layout_graph::LayoutGraph;
#[cfg(test)]
pub(crate) use multilevel::compute_multilevel_positions;
pub use params::GraphParams;
