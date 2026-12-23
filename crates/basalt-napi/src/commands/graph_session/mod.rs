//! Vault-scoped native graph session (ADR-0148 / ADR-0149).
//!
//! Owns filtered topology, the Classic Obsidian-parity simulation, and the
//! lensed graph map hierarchy/coarse layout inside the core process so the
//! renderer receives only the current scene (leaves for Classic, areas and
//! backbone links for Map).

mod filter;
mod seed;
mod wire;

pub mod types;
#[cfg(test)]
mod tests;

use std::collections::{HashMap, VecDeque};
use std::sync::Arc;

use basalt_graph::{
    build_community_overview, build_folder_overview, build_tag_overview, ForceGraph, LayoutGraph,
    MapOverview,
};

use crate::core::app_state::{AppState, CachedTree};
use crate::core::session::{GraphSnapshotRevision, VaultSession};
use crate::error::{AppError, AppResult};

pub use types::{
    GraphColorGroupRule, GraphForcesArgs, GraphLayoutMode, GraphMapLens, GraphPinArgs,
    GraphSessionCloseArgs, GraphSessionOpenArgs, GraphSessionStepArgs,
};

const AUTO_MAP_ENTER_NOTES: usize = 5_000;
const AUTO_MAP_ENTER_EDGES: usize = 12_000;
const AUTO_MAP_EXIT_NOTES: usize = 4_000;
const AUTO_MAP_EXIT_EDGES: usize = 9_000;

pub(crate) const MAX_GRAPH_SESSIONS: usize = 16;

/// Effective layout mode after resolving `Auto`, thresholds, hysteresis, and
/// local-graph forcing.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum SessionMode {
    Classic,
    Map,
}

struct GraphSessionEntry {
    session_id: String,
    sim: Option<ForceGraph>,
    map_positions: Vec<f32>,
    node_paths: Vec<String>,
    local_root_idx: Option<u32>,
    last_revision: GraphSnapshotRevision,
    last_config_hash: u64,
    last_effective_mode: SessionMode,
}

fn resolve_session_mode(
    requested: GraphLayoutMode,
    node_count: usize,
    edge_count: usize,
    local: bool,
    previous: Option<SessionMode>,
) -> SessionMode {
    if local {
        return SessionMode::Classic;
    }
    match requested {
        GraphLayoutMode::Classic => SessionMode::Classic,
        GraphLayoutMode::Map => SessionMode::Map,
        GraphLayoutMode::Auto => {
            let was_map = previous == Some(SessionMode::Map);
            if was_map {
                if node_count < AUTO_MAP_EXIT_NOTES && edge_count < AUTO_MAP_EXIT_EDGES {
                    SessionMode::Classic
                } else {
                    SessionMode::Map
                }
            } else if node_count > AUTO_MAP_ENTER_NOTES || edge_count > AUTO_MAP_ENTER_EDGES {
                SessionMode::Map
            } else {
                SessionMode::Classic
            }
        }
    }
}

fn path_dir(path: &str) -> &str {
    let path = path.strip_prefix('/').unwrap_or(path);
    path.rsplit_once('/').map_or("", |(dir, _)| dir)
}

fn resolve_map_lens(
    requested: Option<GraphMapLens>,
    filtered: &filter::FilteredGraph,
    is_leaf: &[bool],
) -> GraphMapLens {
    if let Some(lens) = requested {
        return lens;
    }
    let leaf_count = is_leaf.iter().filter(|&&leaf| leaf).count();
    if leaf_count == 0 {
        return GraphMapLens::Folders;
    }
    let non_root = is_leaf
        .iter()
        .enumerate()
        .filter(|(i, &leaf)| {
            leaf
                && filtered
                    .paths
                    .get(*i)
                    .is_some_and(|path| !path_dir(path).is_empty())
        })
        .count();
    if non_root * 2 >= leaf_count {
        return GraphMapLens::Folders;
    }
    let tagged = is_leaf
        .iter()
        .enumerate()
        .filter(|(i, &leaf)| {
            leaf
                && filtered
                    .tags
                    .get(*i)
                    .is_some_and(|tags| !tags.is_empty())
        })
        .count();
    if tagged * 5 >= leaf_count * 4 {
        return GraphMapLens::Tags;
    }
    GraphMapLens::Communities
}

fn build_overview(
    lens: GraphMapLens,
    filtered: &filter::FilteredGraph,
    is_leaf: &[bool],
) -> MapOverview {
    match lens {
        GraphMapLens::Folders => build_folder_overview(
            &filtered.paths,
            is_leaf,
            &filtered.directed_edges,
            &filtered.tags,
        ),
        GraphMapLens::Tags => build_tag_overview(
            &filtered.paths,
            is_leaf,
            &filtered.directed_edges,
            &filtered.tags,
        ),
        GraphMapLens::Communities => build_community_overview(
            &filtered.paths,
            is_leaf,
            &filtered.directed_edges,
            &filtered.tags,
        ),
    }
}

fn map_positions(overview: &MapOverview) -> Vec<f32> {
    let mut positions = Vec::with_capacity(overview.areas.len() * 2);
    for area in &overview.areas {
        positions.push(area.x);
        positions.push(area.y);
    }
    positions
}

impl GraphSessionEntry {
    fn positions(&self) -> &[f32] {
        match &self.sim {
            Some(sim) => sim.positions(),
            None => &self.map_positions,
        }
    }

    fn alpha(&self) -> f32 {
        self.sim.as_ref().map_or(0.0, |sim| sim.alpha())
    }

    fn is_settled(&self) -> bool {
        self.sim.as_ref().is_none_or(|sim| sim.is_settled())
    }

    fn build_state_map(&self) -> HashMap<u64, (f32, f32, f32, f32)> {
        let Some(sim) = &self.sim else {
            return HashMap::new();
        };
        let pos = sim.positions();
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

/// LRU-like cache of active graph sessions bounded to [`MAX_GRAPH_SESSIONS`].
pub(crate) struct GraphSessionCache {
    entries: VecDeque<GraphSessionEntry>,
}

impl GraphSessionCache {
    pub(crate) fn new() -> Self {
        Self {
            entries: VecDeque::with_capacity(MAX_GRAPH_SESSIONS),
        }
    }

    fn touch_idx(&mut self, session_id: &str) -> Option<usize> {
        let idx = self
            .entries
            .iter()
            .position(|entry| entry.session_id == session_id)?;
        let last = self.entries.len() - 1;
        if idx != last {
            if let Some(entry) = self.entries.remove(idx) {
                self.entries.push_back(entry);
            }
            Some(last)
        } else {
            Some(idx)
        }
    }

    fn mode_of(&self, session_id: &str) -> Option<SessionMode> {
        self.entries
            .iter()
            .find(|entry| entry.session_id == session_id)
            .map(|entry| entry.last_effective_mode)
    }

    fn insert(&mut self, entry: GraphSessionEntry) {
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
        let Some(pos) = self
            .entries
            .iter()
            .position(|e| e.session_id == session_id)
        else {
            return false;
        };
        self.entries.remove(pos);
        true
    }

    #[cfg(test)]
    pub(crate) fn len(&self) -> usize {
        self.entries.len()
    }

    #[cfg(test)]
    pub(crate) fn contains(&self, session_id: &str) -> bool {
        self.entries.iter().any(|e| e.session_id == session_id)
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

fn current_revision(session: &VaultSession) -> GraphSnapshotRevision {
    let vault = session.vault.read();
    session.graph_snapshot_revision(&vault)
}

fn try_unchanged_response(
    session: &VaultSession,
    args: &GraphSessionOpenArgs,
    config_hash: u64,
    rev: GraphSnapshotRevision,
) -> Option<Vec<u8>> {
    if args.reheat == Some(true) || args.seed_paths.is_some() {
        return None;
    }
    let mut cache = session.graph_sessions.lock();
    let idx = cache.touch_idx(&args.session_id)?;
    let entry = &cache.entries[idx];
    if entry.last_revision != rev || entry.last_config_hash != config_hash {
        return None;
    }
    let local_root_idx = entry.local_root_idx.map_or(-1, |i| i as i32);
    Some(wire::encode_open_unchanged(
        wire::revision_hash(rev),
        entry.alpha(),
        entry.is_settled(),
        local_root_idx,
        entry.positions(),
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
        return Ok(bytes.into());
    }

    let (snapshot, revision) = build_snapshot(&session, &tree_cache)?;
    let mut filtered = filter::build_filtered_graph(&snapshot, &args);
    let previous_mode = session.graph_sessions.lock().mode_of(&args.session_id);
    let effective_mode = resolve_session_mode(
        args.layout_mode,
        filtered.paths.len(),
        filtered.directed_edges.len(),
        args.local,
        previous_mode,
    );

    if effective_mode == SessionMode::Map {
        let is_leaf: Vec<bool> = filtered
            .node_flags
            .iter()
            .map(|&flags| filter::is_map_leaf(flags))
            .collect();
        let lens = resolve_map_lens(args.lens, &filtered, &is_leaf);
        let overview = build_overview(lens, &filtered, &is_leaf);
        let positions = map_positions(&overview);
        let bytes = wire::encode_open_full_map(
            wire::revision_hash(revision),
            0.0,
            true,
            &overview,
            &positions,
            lens,
        );
        let entry = GraphSessionEntry {
            session_id: args.session_id,
            sim: None,
            map_positions: positions,
            node_paths: Vec::new(),
            local_root_idx: None,
            last_revision: revision,
            last_config_hash: config_hash,
            last_effective_mode: effective_mode,
        };
        ensure_fresh(&session)?;
        session.graph_sessions.lock().insert(entry);
        return Ok(bytes.into());
    }

    filter::sort_edges_by_importance(&mut filtered);
    let (prev_state, mode_changed) = {
        let mut cache = session.graph_sessions.lock();
        if let Some(idx) = cache.touch_idx(&args.session_id) {
            let entry = &cache.entries[idx];
            let changed = entry.last_effective_mode != effective_mode;
            if changed {
                (HashMap::new(), true)
            } else {
                (entry.build_state_map(), false)
            }
        } else {
            (
                seed::build_respawn_seed(
                    args.seed_paths.as_deref(),
                    args.seed_positions.as_deref(),
                ),
                false,
            )
        }
    };

    let node_types: Vec<u8> = filtered.node_flags.iter().map(|f| f & 1).collect();
    let layout = LayoutGraph::new(
        filtered.paths.len(),
        filtered.sim_edges.clone(),
        filtered.sim_degrees.clone(),
        node_types,
    );
    let params = seed::map_forces(&args.forces);
    let mut sim = ForceGraph::new(&layout, params);
    let had_seed = if !mode_changed {
        if let Some(seeded) = seed::seed_incremental_positions(&filtered, &prev_state) {
            sim.set_positions(&seeded);
            true
        } else {
            false
        }
    } else {
        false
    };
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
        args.lens.unwrap_or_default(),
    );
    let entry = GraphSessionEntry {
        session_id: args.session_id,
        sim: Some(sim),
        map_positions: Vec::new(),
        node_paths: filtered.paths,
        local_root_idx: filtered.local_root_idx,
        last_revision: revision,
        last_config_hash: config_hash,
        last_effective_mode: effective_mode,
    };
    ensure_fresh(&session)?;
    session.graph_sessions.lock().insert(entry);
    Ok(bytes.into())
}

fn step_graph_session_sync(
    session: Arc<VaultSession>,
    args: GraphSessionStepArgs,
) -> AppResult<Arc<[u8]>> {
    ensure_fresh(&session)?;
    let mut cache = session.graph_sessions.lock();
    let idx = cache
        .touch_idx(&args.session_id)
        .ok_or_else(|| AppError::Validation("graph session not found".into()))?;
    let entry = &mut cache.entries[idx];

    let Some(sim) = entry.sim.as_mut() else {
        let count = (entry.map_positions.len() / 2) as u32;
        let bytes = wire::encode_step_response(
            count,
            0.0,
            true,
            &entry.map_positions[..(count as usize) * 2],
        );
        return Ok(bytes.into());
    };

    if let Some(forces) = &args.forces {
        let p = seed::map_forces(forces);
        sim.update_params(p.repulsion, p.spring_length, p.spring_strength, p.gravity);
    }
    if args.reheat == Some(true) {
        sim.reheat();
    }
    if let Some(target) = args.alpha_target {
        sim.set_alpha_target(target);
    }
    if let Some(pin) = &args.pin {
        sim.set_position(pin.index as usize, pin.x, pin.y);
    }
    if args.unpin == Some(true) {
        sim.unpin();
    }

    let should_step = !sim.is_settled()
        || args.reheat == Some(true)
        || args.pin.is_some()
        || args.alpha_target.is_some_and(|t| t > 0.0);
    if should_step {
        sim.step();
    }

    let bytes = wire::encode_step_response(
        sim.node_count() as u32,
        sim.alpha(),
        sim.is_settled(),
        sim.positions(),
    );
    Ok(bytes.into())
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
