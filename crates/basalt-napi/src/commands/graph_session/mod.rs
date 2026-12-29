//! Vault-scoped native graph session (ADR-0148 Phase 2).
//!
//! Owns filtered topology, incremental outer-annulus seeding, and the
//! `ForceGraph` simulation inside the core process so the renderer never
//! receives raw vault snapshots or runs force physics in WASM.

mod filter;
mod seed;
mod wire;

#[cfg(test)]
mod tests;
pub mod types;

use std::collections::{HashMap, VecDeque};
use std::sync::Arc;

use basalt_graph::{detect_communities, ForceGraph, LayoutGraph, LayoutMode};

use crate::core::app_state::{AppState, CachedTree};
use crate::core::session::{GraphSnapshotRevision, VaultSession};
use crate::error::{AppError, AppResult};

pub use types::{
    GraphColorGroupRule, GraphForcesArgs, GraphLayoutMode, GraphPinArgs, GraphSessionCloseArgs,
    GraphSessionOpenArgs, GraphSessionStepArgs,
};

const AUTO_CLUSTER_THRESHOLD: usize = 5_000;

pub(crate) const MAX_GRAPH_SESSIONS: usize = 16;
const MAX_COMMUNITY_CACHE_ENTRIES: usize = 4;

struct GraphSessionEntryState {
    sim: ForceGraph,
    node_paths: Vec<String>,
    local_root_idx: Option<u32>,
    last_revision: GraphSnapshotRevision,
    last_config_hash: u64,
    last_effective_mode: LayoutMode,
}

impl GraphSessionEntryState {
    fn build_state_map(&self) -> HashMap<u64, (f32, f32, f32, f32)> {
        let pos = self.sim.positions();
        let mut map = HashMap::with_capacity(self.node_paths.len());
        for (i, path) in self.node_paths.iter().enumerate() {
            map.insert(
                seed::fnv1a_64(path.as_bytes()),
                (pos[i * 2], pos[i * 2 + 1], 0.0, 0.0),
            );
        }
        map
    }
}

/// One graph pane/session. The cache holds only the entry handle; the
/// simulation and topology live behind a per-session mutex so stepping one
/// graph pane never blocks another.
struct GraphSessionEntry {
    session_id: String,
    state: parking_lot::Mutex<GraphSessionEntryState>,
}

fn resolve_layout_mode(requested: GraphLayoutMode, node_count: usize) -> LayoutMode {
    match requested {
        GraphLayoutMode::Classic => LayoutMode::Classic,
        GraphLayoutMode::Clustered => LayoutMode::Clustered,
        GraphLayoutMode::Auto => {
            if node_count > AUTO_CLUSTER_THRESHOLD {
                LayoutMode::Clustered
            } else {
                LayoutMode::Classic
            }
        }
    }
}

/// LRU-like cache of active graph sessions bounded to [`MAX_GRAPH_SESSIONS`].
pub(crate) struct GraphSessionCache {
    entries: VecDeque<Arc<GraphSessionEntry>>,
}

impl GraphSessionCache {
    pub(crate) fn new() -> Self {
        Self {
            entries: VecDeque::with_capacity(MAX_GRAPH_SESSIONS),
        }
    }

    /// Look up a session, promote it to MRU, and return its own lock handle.
    /// The cache lock is only held for the lookup, never while simulating.
    fn touch_handle(&mut self, session_id: &str) -> Option<Arc<GraphSessionEntry>> {
        let idx = self
            .entries
            .iter()
            .position(|entry| entry.session_id == session_id)?;
        let last = self.entries.len() - 1;
        if idx != last {
            if let Some(entry) = self.entries.remove(idx) {
                let handle = Arc::clone(&entry);
                self.entries.push_back(entry);
                return Some(handle);
            }
            None
        } else {
            Some(Arc::clone(&self.entries[idx]))
        }
    }

    fn insert(&mut self, entry: Arc<GraphSessionEntry>) {
        if let Some(pos) = self
            .entries
            .iter()
            .position(|e| e.session_id == entry.session_id)
        {
            self.entries.remove(pos);
        }
        while self.entries.len() >= MAX_GRAPH_SESSIONS {
            self.entries.pop_front();
        }
        self.entries.push_back(entry);
    }

    fn remove(&mut self, session_id: &str) -> bool {
        let Some(pos) = self.entries.iter().position(|e| e.session_id == session_id) else {
            return false;
        };
        self.entries.remove(pos);
        true
    }

    pub(crate) fn clear(&mut self) {
        self.entries.clear();
    }

    #[cfg(test)]
    pub(crate) fn len(&self) -> usize {
        self.entries.len()
    }

    #[cfg(test)]
    pub(crate) fn contains(&self, session_id: &str) -> bool {
        self.entries.iter().any(|e| e.session_id == session_id)
    }

    #[cfg(test)]
    fn find_entry(&self, session_id: &str) -> Option<Arc<GraphSessionEntry>> {
        self.entries
            .iter()
            .find(|e| e.session_id == session_id)
            .cloned()
    }
}

fn ensure_fresh(session: &VaultSession) -> AppResult<()> {
    if session.token.is_stale() {
        return Err(AppError::Other("vault changed during graph session".into()));
    }
    Ok(())
}

fn build_snapshot(
    session: &VaultSession,
    tree_cache: &parking_lot::Mutex<Option<CachedTree>>,
) -> AppResult<(Arc<basalt_vault::GraphSnapshot>, GraphSnapshotRevision)> {
    let vault = session.vault.read();
    let revision = session.graph_snapshot_revision(&vault);
    {
        let guard = session.graph_snapshot_cache.lock();
        if let Some((cached_rev, cached_snap)) = guard.as_ref() {
            if *cached_rev == revision {
                return Ok((Arc::clone(cached_snap), revision));
            }
        }
    }
    let flat_tree = session
        .cached_tree(tree_cache, &vault, None)
        .filter(|(tree_rev, _)| *tree_rev == revision.tree_revision)
        .and_then(|(_, bytes)| basalt_vault::decode_flat_tree_binary(&bytes))
        .unwrap_or_else(|| basalt_vault::build_flat_tree_warm(&vault, &session.path));
    let snapshot = Arc::new(basalt_vault::build_graph_snapshot(
        &vault,
        &session.path,
        &flat_tree,
    )?);
    *session.graph_snapshot_cache.lock() = Some((revision, Arc::clone(&snapshot)));
    Ok((snapshot, revision))
}

fn cached_or_detect_communities(
    session: &VaultSession,
    revision: GraphSnapshotRevision,
    topology_hash: u64,
    node_count: usize,
    sim_edges: &[(u32, u32)],
) -> Arc<Vec<u32>> {
    let key = (revision, topology_hash);
    {
        let mut guard = session.graph_community_cache.lock();
        if let Some(pos) = guard.iter().position(|(k, _)| *k == key) {
            if guard[pos].1.len() == node_count {
                if pos + 1 < guard.len() {
                    if let Some(entry) = guard.remove(pos) {
                        guard.push_back(entry);
                    }
                }
                return Arc::clone(&guard[guard.len() - 1].1);
            }
            guard.remove(pos);
        }
    }
    let comm = detect_communities(node_count, sim_edges);
    let labels = Arc::new(comm.labels);
    {
        let mut guard = session.graph_community_cache.lock();
        if let Some(pos) = guard.iter().position(|(k, _)| *k == key) {
            guard.remove(pos);
        }
        while guard.len() >= MAX_COMMUNITY_CACHE_ENTRIES {
            guard.pop_front();
        }
        guard.push_back((key, Arc::clone(&labels)));
    }
    labels
}

fn current_revision(session: &VaultSession) -> GraphSnapshotRevision {
    let vault = session.vault.read();
    session.graph_snapshot_revision(&vault)
}

fn try_unchanged_response(
    session: &VaultSession,
    args: &GraphSessionOpenArgs,
    config_hash: u64,
    rev: GraphSnapshotRevision,
) -> Option<Arc<[u8]>> {
    if args.reheat == Some(true) || args.seed_paths.is_some() {
        return None;
    }
    let entry = session
        .graph_sessions
        .lock()
        .touch_handle(&args.session_id)?;
    let state = entry.state.lock();
    if state.last_revision != rev || state.last_config_hash != config_hash {
        return None;
    }
    let local_root_idx = state.local_root_idx.map_or(-1, |i| i as i32);
    Some(wire::encode_open_unchanged(
        wire::revision_hash(rev),
        state.sim.alpha(),
        state.sim.is_settled(),
        local_root_idx,
        state.sim.positions(),
    ))
}

fn open_graph_session_sync(
    session: Arc<VaultSession>,
    tree_cache: Arc<parking_lot::Mutex<Option<CachedTree>>>,
    args: GraphSessionOpenArgs,
) -> AppResult<Arc<[u8]>> {
    ensure_fresh(&session)?;
    let config_hash = seed::compute_config_hash(&args);
    let rev = current_revision(&session);
    if let Some(bytes) = try_unchanged_response(&session, &args, config_hash, rev) {
        return Ok(bytes);
    }

    let (snapshot, revision) = build_snapshot(&session, &tree_cache)?;
    let mut filtered = filter::build_filtered_graph(&snapshot, &args);
    let effective_mode = resolve_layout_mode(args.layout_mode, filtered.paths.len());
    let is_clustered = effective_mode == LayoutMode::Clustered;
    if is_clustered {
        let topology_hash = seed::compute_topology_hash(&args);
        let labels = cached_or_detect_communities(
            &session,
            revision,
            topology_hash,
            filtered.paths.len(),
            &filtered.sim_edges,
        );
        filtered.clusters = (*labels).clone();
    }
    filter::sort_edges_by_importance(&mut filtered, is_clustered);

    let existing = session.graph_sessions.lock().touch_handle(&args.session_id);
    let (prev_state, mode_changed) = match existing {
        Some(entry) => {
            let state = entry.state.lock();
            let changed = state.last_effective_mode != effective_mode;
            if changed {
                (HashMap::new(), true)
            } else {
                (state.build_state_map(), false)
            }
        }
        None => (
            seed::build_respawn_seed(args.seed_paths.as_deref(), args.seed_positions.as_deref()),
            false,
        ),
    };

    // Compute incremental seeds *before* constructing ForceGraph so a
    // clustered refresh skips the entire multilevel layout pass.
    let seeded_positions = if !mode_changed {
        seed::seed_incremental_positions(&filtered, &prev_state)
    } else {
        None
    };
    let had_seed = seeded_positions.is_some();

    let node_types: Vec<u8> = filtered.node_flags.iter().map(|f| f & 1).collect();
    let layout = LayoutGraph::new(
        filtered.paths.len(),
        filtered.sim_edges.clone(),
        filtered.sim_degrees.clone(),
        node_types,
    );
    let params = seed::map_forces(&args.forces);
    let mut sim =
        ForceGraph::new_with_mode_and_seed(&layout, params, effective_mode, seeded_positions);
    if args.reheat == Some(true) || !had_seed {
        sim.reheat();
    } else if args.seed_paths.is_some() {
        sim.set_alpha_target(0.0);
        sim.set_alpha(0.05);
    } else {
        sim.set_alpha_target(0.0);
        sim.set_alpha(0.5);
    }

    let bytes = wire::encode_open_full(
        wire::revision_hash(revision),
        sim.alpha(),
        sim.is_settled(),
        &filtered,
        sim.positions(),
    );
    let state = GraphSessionEntryState {
        sim,
        node_paths: filtered.paths,
        local_root_idx: filtered.local_root_idx,
        last_revision: revision,
        last_config_hash: config_hash,
        last_effective_mode: effective_mode,
    };
    let entry = Arc::new(GraphSessionEntry {
        session_id: args.session_id,
        state: parking_lot::Mutex::new(state),
    });
    ensure_fresh(&session)?;
    session.graph_sessions.lock().insert(entry);
    Ok(bytes)
}

fn step_graph_session_sync(
    session: Arc<VaultSession>,
    args: GraphSessionStepArgs,
) -> AppResult<Arc<[u8]>> {
    ensure_fresh(&session)?;
    let entry = session
        .graph_sessions
        .lock()
        .touch_handle(&args.session_id)
        .ok_or_else(|| AppError::Validation("graph session not found".into()))?;
    let mut state = entry.state.lock();

    if let Some(forces) = &args.forces {
        let p = seed::map_forces(forces);
        state
            .sim
            .update_params(p.repulsion, p.spring_length, p.spring_strength, p.gravity);
    }
    if args.reheat == Some(true) {
        state.sim.reheat();
    }
    if let Some(target) = args.alpha_target {
        state.sim.set_alpha_target(target);
    }
    if let Some(pin) = &args.pin {
        state.sim.set_position(pin.index as usize, pin.x, pin.y);
    }
    if args.unpin == Some(true) {
        state.sim.unpin();
    }

    let should_step = !state.sim.is_settled()
        || args.reheat == Some(true)
        || args.pin.is_some()
        || args.unpin == Some(true)
        || args.alpha_target.is_some_and(|t| t > 0.0);
    if should_step {
        state.sim.step();
    }

    let bytes = wire::encode_step_response(
        state.sim.node_count() as u32,
        state.sim.alpha(),
        state.sim.is_settled(),
        state.sim.positions(),
    );
    Ok(bytes)
}

/// Open or refresh a native core-process graph session, returning a `BGS1` frame.
pub async fn graph_session_open(
    state: &AppState,
    args: GraphSessionOpenArgs,
) -> AppResult<Arc<[u8]>> {
    let session = state.session()?;
    let tree_cache = Arc::clone(&state.cached_tree);
    tokio::task::spawn_blocking(move || open_graph_session_sync(session, tree_cache, args))
        .await
        .map_err(|e| AppError::Other(format!("graph session open failed: {e}")))?
}

/// Advance a native core-process graph session by one step, returning a `BGST` frame.
pub async fn graph_session_step(
    state: &AppState,
    args: GraphSessionStepArgs,
) -> AppResult<Arc<[u8]>> {
    let session = state.session()?;
    tokio::task::spawn_blocking(move || step_graph_session_sync(session, args))
        .await
        .map_err(|e| AppError::Other(format!("graph session step failed: {e}")))?
}

/// Close and drop a native core-process graph session.
pub fn graph_session_close(state: &AppState, args: GraphSessionCloseArgs) -> AppResult<bool> {
    let session = state.session()?;
    ensure_fresh(&session)?;
    let removed = session.graph_sessions.lock().remove(&args.session_id);
    Ok(removed)
}
