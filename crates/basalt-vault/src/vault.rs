use crate::asset_index::AssetIndex;
use crate::indexer::FileStamp;
use crate::leaf::classify_document_with_bounds;
use crate::note_record::NoteRecord;
use basalt_graph::NodeId;
use basalt_graph::NoteGraph;
use basalt_graph::StringArena;
use basalt_parser::extract_metadata_with_sink;
use basalt_types::frontmatter::FrontmatterEncoder;
use basalt_types::{
    decode_frontmatter_pairs, validate_blob, CompactString, FileMetadata, FrontmatterPool,
    TagKey, TypedValue, VaultChange, VaultChangeKind,
};
use rustc_hash::FxHashMap;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::Arc;

/// Cached asset lookup keys used to avoid per-link `resolve_asset` work when
/// an extensionless wikilink cannot match any indexed asset filename/stem.
#[derive(Debug, Clone)]
struct AssetKeys {
    name: String,
    stem_lower: Option<String>,
}

#[derive(Debug, Clone)]
struct AssetTargetCache {
    revision: u64,
    all_ascii: bool,
    keys: Vec<AssetKeys>,
    names_lower: HashSet<String>,
    stems_lower: HashSet<String>,
    name_first: [bool; 128],
    stem_first: [bool; 128],
}

impl AssetTargetCache {
    fn build(asset_index: &AssetIndex) -> Self {
        let mut keys = Vec::new();
        let mut all_ascii = true;
        let mut names_lower = HashSet::new();
        let mut stems_lower = HashSet::new();
        let mut name_first = [false; 128];
        let mut stem_first = [false; 128];
        for asset in asset_index.iter() {
            let name = asset.file_name().to_string();
            let stem_lower = basalt_types::stem_lower(&name).filter(|s| !s.is_empty());
            all_ascii &= name.is_ascii();
            if let Some(stem) = &stem_lower {
                all_ascii &= stem.is_ascii();
                stems_lower.insert(stem.clone());
                if let Some(&first) = stem.as_bytes().first() {
                    stem_first[first.to_ascii_lowercase() as usize] = true;
                }
            }
            if let Some(&first) = name.as_bytes().first() {
                name_first[first.to_ascii_lowercase() as usize] = true;
            }
            names_lower.insert(name.to_ascii_lowercase());
            keys.push(AssetKeys { name, stem_lower });
        }
        Self {
            revision: asset_index.revision(),
            all_ascii,
            keys,
            names_lower,
            stems_lower,
            name_first,
            stem_first,
        }
    }

    /// Whether registering this link target against the asset index could
    /// change anything. Extensionless note links only matter when they match
    /// an indexed asset path/name/stem; asset-shaped targets always register
    /// (they may become pending and flush when the asset arrives).
    #[inline]
    fn link_needs_registration(&self, target: &str) -> bool {
        let raw = target.as_bytes();
        let trimmed = if matches!(raw.first(), Some(b) if (b'!'..128).contains(b))
            && matches!(raw.last(), Some(b) if (b'!'..128).contains(b))
        {
            target
        } else {
            target.trim()
        };
        if trimmed.is_empty() {
            return false;
        }
        let bytes = trimmed.as_bytes();
        let mut end = bytes.len();
        if matches!(bytes[end - 1], b'/' | b'\\') {
            while end > 0 && matches!(bytes[end - 1], b'/' | b'\\') {
                end -= 1;
            }
        }
        let scan = &bytes[..end];
        let mut idx = scan.len();
        let mut name_start = 0;
        let mut last_dot: Option<usize> = None;
        while idx > 0 {
            idx -= 1;
            let b = scan[idx];
            if b == b'/' || b == b'\\' {
                name_start = idx + 1;
                break;
            }
            if b == b'.' && last_dot.is_none() {
                last_dot = Some(idx);
            }
        }
        let has_ext = match last_dot {
            Some(dot) => dot > name_start && dot + 1 < scan.len(),
            None => false,
        };
        if has_ext {
            return true;
        }
        if self.keys.is_empty() {
            return false;
        }
        if !self.all_ascii || !target.is_ascii() {
            return true;
        }
        let name = if name_start < scan.len() {
            &trimmed[name_start..end]
        } else {
            trimmed
        };
        let target_stem = if last_dot.is_some() || name.as_bytes().contains(&b'.') {
            basalt_types::stem_of(name)
        } else {
            Some(name)
        };
        // Any matching asset path ends in `name`, so its filename matches
        // `name`; stem matches compare against `target_stem`. Use first-byte
        // bitmaps to reject the common case in one lookup.
        let first_byte = scan.get(name_start).copied().unwrap_or(bytes[0]);
        let name0 = first_byte.to_ascii_lowercase() as usize;
        let stem0 = target_stem.map(|s| s.as_bytes()[0].to_ascii_lowercase() as usize);
        if name0 >= 128
            || !self.name_first[name0]
                && !stem0.is_some_and(|idx| idx < 128 && self.stem_first[idx])
        {
            return false;
        }
        if self.keys.len() <= 8 {
            for key in &self.keys {
                if key.name.eq_ignore_ascii_case(name)
                    || target_stem.is_some_and(|stem| {
                        key.stem_lower
                            .as_deref()
                            .is_some_and(|asset_stem| stem.eq_ignore_ascii_case(asset_stem))
                    })
                {
                    return true;
                }
            }
            return false;
        }
        let name_lower = name.to_ascii_lowercase();
        if self.names_lower.contains(&name_lower) {
            return true;
        }
        target_stem
            .and_then(basalt_types::stem_lower)
            .is_some_and(|stem| self.stems_lower.contains(&stem))
    }
}

/// Reusable scratch buffers/caches for bulk warm hydration.
pub(crate) struct HydrateScratch {
    tags: Vec<TagKey>,
    /// Dense by unified arena id: parsed `TagKey` cache for hydration.
    tag_keys: Vec<Option<TagKey>>,
}

impl HydrateScratch {
    pub(crate) fn new() -> Self {
        Self {
            tags: Vec::new(),
            tag_keys: Vec::new(),
        }
    }
}

/// Injected post-commit notification sink. `Vault` stays host-free: the
/// session installs a closure that enqueues the change for the host publisher.
#[derive(Clone, Default)]
pub struct ChangeSink(Option<Arc<dyn Fn(VaultChange) + Send + Sync>>);

impl std::fmt::Debug for ChangeSink {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ChangeSink")
            .field("installed", &self.0.is_some())
            .finish()
    }
}

impl ChangeSink {
    fn emit(&self, change: VaultChange) {
        if let Some(sink) = &self.0 {
            sink(change);
        }
    }
}

/// Revisions of vault data used by the tree projection and graph snapshot
/// caches (ADR-107). `note_revision` covers the inputs of the tree payload
/// (path set, leaf kind, timestamps); `link_revision` covers links, embeds and
/// tags, which the graph snapshot reads; `asset_revision` covers attachments.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
pub struct VaultGraphRevision {
    pub note_revision: u64,
    pub link_revision: u64,
    pub asset_revision: u64,
}
impl From<(u64, u64)> for VaultGraphRevision {
    fn from((note_revision, asset_revision): (u64, u64)) -> Self {
        Self {
            note_revision,
            link_revision: note_revision,
            asset_revision,
        }
    }
}

const STAMP_NONE: u32 = u32::MAX;

/// Two optional seconds timestamps packed into 8 bytes. The all-`u32::MAX`
/// row is the absent/empty sentinel (valid until year 2106).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
struct CompactStamps {
    mtime: u32,
    ctime: u32,
}

impl Default for CompactStamps {
    fn default() -> Self {
        Self {
            mtime: STAMP_NONE,
            ctime: STAMP_NONE,
        }
    }
}

impl CompactStamps {
    #[inline]
    fn encode(value: Option<u64>) -> u32 {
        match value {
            Some(secs) => secs.min((STAMP_NONE - 1) as u64) as u32,
            None => STAMP_NONE,
        }
    }

    #[inline]
    fn decode(value: u32) -> Option<u64> {
        (value != STAMP_NONE).then_some(value as u64)
    }

    #[inline]
    fn from_pair(mtime: Option<u64>, ctime: Option<u64>) -> Self {
        Self {
            mtime: Self::encode(mtime),
            ctime: Self::encode(ctime),
        }
    }

    #[inline]
    fn as_pair(self) -> (Option<u64>, Option<u64>) {
        (Self::decode(self.mtime), Self::decode(self.ctime))
    }

    #[inline]
    fn is_empty(self) -> bool {
        self.mtime == STAMP_NONE && self.ctime == STAMP_NONE
    }
}

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
pub struct Vault {
    /// Note internment + link/tag graph. `pub(crate)`: consumers must go
    /// through the note-query accessors (`notes`, `note_path`, `metadata`,
    /// `get_forward_links`) so the graph representation can evolve without
    /// breaking basalt-tables or the command layer.
    pub(crate) arena: StringArena,
    pub(crate) graph: NoteGraph,
    /// Asset index — already a self-contained module with its own surface
    /// (`AssetIndex::{upsert, remove, get, all}`), so the field stays public.
    pub asset_index: AssetIndex,
    /// Structural revision of the candidate set (paths, leaf kinds, folders):
    /// the inputs the suggest cache keys on. Timestamp-only updates must not
    /// advance this — content autosaves would wipe a 25k `SuggestIndex`.
    #[serde(skip)]
    structure_revision: u64,
    /// Combined revision of every input of the tree payload (structure and
    /// timestamps), distinct from the suggest cache's structure revision.
    #[serde(skip)]
    tree_revision: u64,
    #[serde(skip)]
    link_revision: u64,
    #[serde(skip)]
    change_sink: ChangeSink,
    /// Shared flat string pool for encoded frontmatter keys and values only;
    /// note tag/link/embed symbols live in the unified `arena`.
    #[serde(default)]
    pub(crate) frontmatter_pool: FrontmatterPool,
    /// Lazily built canonical link-key index. Derived from note paths and
    /// frontmatter aliases; never serialized, invalidated only when that
    /// structure changes (not on content-only edits).
    #[serde(skip)]
    pub(crate) link_key_cache: crate::links::LinkKeyCache,
    /// Dense note table. Membership is defined by a valid `node_slots` entry;
    /// swap-remove keeps both tables dense.
    notes: Vec<NoteRecord>,
    /// `NodeId` index -> dense slot + 1 (`0` means "not a note"). Kept separate
    /// from `NoteRecord` so link/tag interned ids never look like notes.
    node_slots: Vec<u32>,
    /// Packed frontmatter blob bytes referenced by `NoteRecord::fm_offset` /
    /// `fm_len`; bounded dead-space compaction reclaims replaced/removed notes.
    #[serde(default)]
    pub(crate) fm_bytes: Vec<u8>,
    /// Packed unified-arena `NodeId` spans (tags, links, embeds) referenced by
    /// `NoteRecord::sym_offset` and its three lengths.
    #[serde(default)]
    pub(crate) note_symbols: Vec<NodeId>,
    #[serde(skip)]
    fm_dead_bytes: usize,
    #[serde(skip)]
    sym_dead_slots: usize,
    /// Per-note revision (ADR-0140 §15), densely indexed by note slot.
    #[serde(skip)]
    note_revisions: Vec<u64>,
    /// Per-note seconds timestamps, densely indexed by note slot.
    timestamps: Vec<CompactStamps>,
    /// Timestamps for non-note paths (assets, pre-add staging), sparse by node.
    #[serde(skip)]
    extra_timestamps: FxHashMap<NodeId, CompactStamps>,
    /// Exact file stamps observed while reading notes (indexing / warm
    /// hydration), densely indexed by note slot; reused by
    /// `VaultDb::persist_vault` to avoid re-statting.
    #[serde(skip)]
    observed_stamps: Vec<Option<FileStamp>>,
    /// Cached asset lookup keys keyed by `asset_index.revision()`.
    #[serde(skip)]
    asset_target_cache: Option<AssetTargetCache>,
    /// Derived from `notes` on every add/remove; never serialized so it
    /// cannot disagree with the notes after a restore.
    #[serde(skip)]
    tag_index: crate::tag_index::TagIndex,
    /// New path -> old path for the next `add_note_metadata` in a rename/move.
    #[serde(skip)]
    pending_replacements: HashMap<String, String>,
    /// Known vault-relative directory paths (including empty folders) so warm
    /// tree builds stay zero-I/O while preserving empty folders.
    #[serde(skip)]
    empty_dirs: HashSet<String>,
    /// True when the graph's tag nodes were already pruned at the end of the
    /// current note batch. Bulk hydration calls `end_note_batch()` (prune) and
    /// then `prune_orphan_tags()`; this makes the second pass a true no-op
    /// instead of a duplicate graph walk + metadata revision bump.
    #[serde(skip)]
    tags_clean: bool,
}

impl Vault {
    pub fn new() -> Self {
        Self {
            arena: StringArena::new(),
            graph: NoteGraph::new(),
            asset_index: AssetIndex::new(),
            frontmatter_pool: FrontmatterPool::new(),
            link_key_cache: crate::links::LinkKeyCache::default(),
            notes: Vec::new(),
            node_slots: Vec::new(),
            fm_bytes: Vec::new(),
            note_symbols: Vec::new(),
            fm_dead_bytes: 0,
            sym_dead_slots: 0,
            note_revisions: Vec::new(),
            timestamps: Vec::new(),
            extra_timestamps: FxHashMap::default(),
            observed_stamps: Vec::new(),
            asset_target_cache: None,
            structure_revision: 0,
            tree_revision: 0,
            link_revision: 0,
            change_sink: ChangeSink::default(),
            tag_index: crate::tag_index::TagIndex::default(),
            pending_replacements: HashMap::new(),
            empty_dirs: HashSet::new(),
            tags_clean: false,
        }
    }

    pub(crate) fn reserve_for_populate(
        &mut self,
        notes: usize,
        fm_bytes: usize,
        note_symbols: usize,
    ) {
        self.ensure_node_tables();
        self.node_slots.reserve(1024);
        self.notes.reserve_exact(notes);
        self.timestamps.reserve_exact(notes);
        self.observed_stamps.reserve_exact(notes);
        self.note_revisions.reserve_exact(notes);
        self.fm_bytes.reserve_exact(fm_bytes);
        self.note_symbols.reserve_exact(note_symbols);
        self.arena.reserve(1024);
        self.graph.reserve_bulk_nodes(notes, note_symbols);
    }

    /// Grow the `NodeId`-indexed notes-membership table to cover every
    /// interned string. Dense per-slot tables grow with `notes` instead.
    #[inline]
    fn ensure_node_tables(&mut self) {
        let len = self.arena.len();
        if self.node_slots.len() < len {
            self.node_slots.resize(len, 0);
        }
    }

    #[inline]
    fn note_slot(&self, id: NodeId) -> Option<usize> {
        let raw = *self.node_slots.get(id.index())?;
        if raw == 0 {
            None
        } else {
            Some(raw as usize - 1)
        }
    }

    #[inline]
    pub(crate) fn note_id_for_path(&self, path: &str) -> Option<NodeId> {
        let id = self.arena.get_id(path)?;
        self.note_slot(id)?;
        Some(id)
    }

    pub fn empty_dirs(&self) -> impl Iterator<Item = &str> {
        self.empty_dirs.iter().map(String::as_str)
    }

    pub fn set_empty_dirs<I>(&mut self, dirs: I) -> bool
    where
        I: IntoIterator<Item = String>,
    {
        let next: HashSet<String> = dirs
            .into_iter()
            .map(|d| d.trim_matches('/').to_string())
            .filter(|d| !d.is_empty())
            .collect();
        if next != self.empty_dirs {
            self.empty_dirs = next;
            self.bump_structure_revision();
            true
        } else {
            false
        }
    }

    pub fn add_empty_dir(&mut self, rel: &str) {
        let trimmed = rel.trim_matches('/');
        if !trimmed.is_empty() && self.empty_dirs.insert(trimmed.to_string()) {
            self.bump_structure_revision();
        }
    }

    pub fn remove_empty_dir_prefix(&mut self, prefix: &str) {
        let trimmed = prefix.trim_matches('/');
        if trimmed.is_empty() {
            return;
        }
        let slash = format!("{trimmed}/");
        let before = self.empty_dirs.len();
        self.empty_dirs
            .retain(|d| d != trimmed && !d.starts_with(&slash));
        if self.empty_dirs.len() != before {
            self.bump_structure_revision();
        }
    }

    pub fn rekey_empty_dir_prefix(&mut self, old_prefix: &str, new_prefix: &str) {
        let old_trimmed = old_prefix.trim_matches('/');
        let new_trimmed = new_prefix.trim_matches('/');
        if old_trimmed.is_empty() || new_trimmed.is_empty() || old_trimmed == new_trimmed {
            return;
        }
        let old_slash = format!("{old_trimmed}/");
        let mut changed = false;
        let updated: HashSet<String> = self
            .empty_dirs
            .drain()
            .map(|d| {
                if d == old_trimmed {
                    changed = true;
                    new_trimmed.to_string()
                } else if let Some(rest) = d.strip_prefix(&old_slash) {
                    changed = true;
                    format!("{new_trimmed}/{rest}")
                } else {
                    d
                }
            })
            .collect();
        self.empty_dirs = updated;
        if changed {
            self.bump_structure_revision();
        }
    }

    /// Pair a pending new note path with the path it replaced. The next
    /// `add_note_metadata` for `new_path` emits `old_path` in its change.
    pub fn replace_path(&mut self, old_path: &str, new_path: &str) {
        self.link_key_cache.invalidate();
        self.pending_replacements
            .insert(new_path.to_string(), old_path.to_string());
    }

    /// Install the one post-commit notification sink for a live session.
    pub fn set_change_sink(&mut self, sink: Arc<dyn Fn(VaultChange) + Send + Sync>) {
        self.change_sink = ChangeSink(Some(sink));
    }

    /// Clear the sink (tests, detached vaults).
    pub fn clear_change_sink(&mut self) {
        self.change_sink = ChangeSink::default();
    }

    /// Defer tag pruning to the end of a batch (ADR-107 step 3). Bulk loaders
    /// add thousands of notes; pruning per note walks every tag node each time.
    pub fn begin_note_batch(&mut self) {
        self.graph.set_defer_tag_prune(true);
    }

    pub fn end_note_batch(&mut self) {
        self.end_note_batch_inner(true);
    }

    /// Finish a bulk hydration batch. Every hydrated tag is anchored by a live
    /// note, so the orphan-tag prune pass is a no-op and can be skipped.
    pub(crate) fn end_note_batch_hydrated(&mut self) {
        self.end_note_batch_inner(false);
    }

    fn end_note_batch_inner(&mut self, prune_tags: bool) {
        self.graph.set_defer_tag_prune(false);
        if prune_tags {
            self.graph.prune_orphan_tags();
        }
        self.tags_clean = true;
        if self.fm_dead_bytes > 0 || self.sym_dead_slots > 0 {
            self.compact_arenas();
        }
        self.notes.shrink_to_fit();
        self.node_slots.shrink_to_fit();
        self.fm_bytes.shrink_to_fit();
        self.note_symbols.shrink_to_fit();
        self.note_revisions.shrink_to_fit();
        self.timestamps.shrink_to_fit();
        self.observed_stamps.shrink_to_fit();
        self.extra_timestamps.shrink_to_fit();
        self.frontmatter_pool.shrink_to_fit();
        self.arena.shrink_to_fit();
        // No unconditional link-revision bump: `add_note_metadata` and
        // `remove_note` already bump it per note whose tags/links actually
        // changed, so an empty or prose-only batch must not invalidate
        // link consumers (ADR-0140 §17 — ghost/no-op applies stay no-ops).
    }

    /// Rebuild both packed arenas around live spans, dropping dead slack and
    /// re-anchoring every live `NoteRecord`.
    fn compact_arenas(&mut self) {
        let mut fm_bytes = Vec::with_capacity(
            self.fm_bytes.len().saturating_sub(self.fm_dead_bytes),
        );
        let mut note_symbols = Vec::with_capacity(
            self.note_symbols
                .len()
                .saturating_sub(self.sym_dead_slots),
        );
        for record in &mut self.notes {
            if record.fm_len != crate::note_record::FM_NONE {
                let start = record.fm_offset as usize;
                let end = start.saturating_add(record.fm_len as usize);
                if let Some(slice) = self.fm_bytes.get(start..end) {
                    record.fm_offset = fm_bytes.len() as u32;
                    fm_bytes.extend_from_slice(slice);
                } else {
                    record.fm_len = crate::note_record::FM_NONE;
                    record.fm_offset = 0;
                }
            } else {
                record.fm_offset = 0;
            }
            let count = record.symbol_count();
            let start = record.sym_offset as usize;
            let end = start.saturating_add(count);
            if let Some(slice) = self.note_symbols.get(start..end) {
                record.sym_offset = note_symbols.len() as u32;
                note_symbols.extend_from_slice(slice);
            } else {
                record.sym_offset = note_symbols.len() as u32;
                record.tag_len = 0;
                record.link_len = 0;
                record.embed_len = 0;
            }
        }
        self.fm_bytes = fm_bytes;
        self.note_symbols = note_symbols;
        self.fm_dead_bytes = 0;
        self.sym_dead_slots = 0;
    }

    #[inline]
    fn maybe_compact_arenas(&mut self) {
        const FM_COMPACT_MIN_DEAD: usize = 64 * 1024;
        const SYM_COMPACT_MIN_DEAD: usize = 16 * 1024;
        let fm_live = self.fm_bytes.len().saturating_sub(self.fm_dead_bytes);
        let sym_live = self
            .note_symbols
            .len()
            .saturating_sub(self.sym_dead_slots);
        if (self.fm_dead_bytes >= FM_COMPACT_MIN_DEAD && self.fm_dead_bytes > fm_live)
            || (self.sym_dead_slots >= SYM_COMPACT_MIN_DEAD && self.sym_dead_slots > sym_live)
        {
            self.compact_arenas();
        }
    }

    #[inline]
    fn release_record_spans(&mut self, record: &NoteRecord) {
        if record.fm_len != crate::note_record::FM_NONE {
            self.fm_dead_bytes = self.fm_dead_bytes.saturating_add(record.fm_len as usize);
        }
        self.sym_dead_slots = self
            .sym_dead_slots
            .saturating_add(record.symbol_count());
    }

    /// Record an attachment add/update through the change sink.
    pub fn upsert_asset(&mut self, info: basalt_types::AssetInfo) {
        let path = info.path.clone();
        self.asset_index.upsert(info);
        self.asset_target_cache = None;
        self.change_sink
            .emit(VaultChange::new(path, VaultChangeKind::Modified));
    }

    pub fn remove_asset(&mut self, path: &str) {
        // Ghost removal (ADR-0140 §17): an absent asset is a true no-op —
        // no revision bump, no change emit, no scan.
        if self.asset_index.get(path).is_none() {
            return;
        }
        self.asset_index.remove(path);
        self.asset_target_cache = None;
        self.change_sink
            .emit(VaultChange::new(path, VaultChangeKind::Removed));
    }

    fn ensure_asset_target_cache(&mut self) {
        let revision = self.asset_index.revision();
        if self
            .asset_target_cache
            .as_ref()
            .is_none_or(|cache| cache.revision != revision)
        {
            self.asset_target_cache = Some(AssetTargetCache::build(&self.asset_index));
        }
    }

    pub fn add_note_metadata(&mut self, path: &str, meta: FileMetadata) {
        self.tags_clean = false;
        debug_assert!(meta.frontmatter.as_ref().is_none_or(|blob| validate_blob(
            blob.as_slice(),
            self.frontmatter_pool.len() as u32
        )
        .is_ok()));
        let previous_id = self.arena.get_id(path);
        let existing_slot = previous_id.and_then(|id| self.note_slot(id));
        let existed = existing_slot.is_some();
        if !meta.embeds.is_empty() || existed {
            self.asset_index
                .register_embeds(path, meta.embeds.iter().map(|s| s.as_str()));
        }
        if !meta.links.is_empty() || existed {
            self.ensure_asset_target_cache();
            let cache = self.asset_target_cache.take();
            if let Some(cache) = &cache {
                let mut filtered: Vec<&str> = Vec::new();
                for target in &meta.links {
                    let target = target.as_str();
                    if cache.link_needs_registration(target) {
                        filtered.push(target);
                    }
                }
                if !filtered.is_empty() || existed {
                    self.asset_index.register_links(path, filtered);
                }
            }
            self.asset_target_cache = cache;
        }
        let (tags_changed, links_changed, structure_changed, aliases_changed, previous_tags) =
            if let Some(slot) = existing_slot {
                let record = &self.notes[slot];
                let arena = &self.arena;
                let symbols = &self.note_symbols;
                let tags_changed = !record.tags_match(arena, symbols, &meta.tags);
                let links_changed = !record.links_match(arena, symbols, &meta.links)
                    || !record.embeds_match(arena, symbols, &meta.embeds);
                let structure_changed = record.leaf_kind() != meta.leaf_kind;
                let aliases_changed = !record
                    .aliases()
                    .iter()
                    .map(CompactString::as_str)
                    .eq(meta.aliases.iter().map(CompactString::as_str));
                let previous_tags = crate::tag_index::tag_keys_iter(
                    record.tag_slices(arena, symbols).iter(),
                );
                (
                    tags_changed,
                    links_changed,
                    structure_changed,
                    aliases_changed,
                    previous_tags,
                )
            } else {
                (true, true, true, true, Vec::new())
            };
        let tags = crate::tag_index::tag_keys_iter(meta.tags.iter().map(|s| s.as_str()));
        let FileMetadata {
            frontmatter,
            tags: meta_tags,
            links: meta_links,
            embeds: meta_embeds,
            aliases,
            inline_fields,
            tasks,
            leaf_kind,
        } = meta;

        let path_id = self.arena.get_or_insert(path);
        let (fm_offset, fm_len) = match frontmatter.as_ref() {
            Some(blob) => {
                let bytes = blob.as_slice();
                let start = self.fm_bytes.len();
                let end = start.saturating_add(bytes.len());
                if u32::try_from(start).is_err() || u32::try_from(end).is_err() {
                    // Frontmatter arena overflow is unreachable for real vaults;
                    // preserve a valid empty record rather than truncating spans.
                    (0, crate::note_record::FM_NONE)
                } else {
                    self.fm_bytes.extend_from_slice(bytes);
                    (start as u32, bytes.len() as u32)
                }
            }
            None => (0, crate::note_record::FM_NONE),
        };

        let sym_start = self.note_symbols.len();
        for tag in meta_tags.iter() {
            let id = self.arena.get_or_insert(tag.as_str());
            self.note_symbols.push(id);
        }
        let tag_len = (self.note_symbols.len() - sym_start) as u32;
        for link in meta_links.iter() {
            let id = self.arena.get_or_insert(link.as_str());
            self.note_symbols.push(id);
        }
        let link_len = (self.note_symbols.len() - sym_start) as u32 - tag_len;
        for embed in meta_embeds.iter() {
            let id = self.arena.get_or_insert(embed.as_str());
            self.note_symbols.push(id);
        }
        let embed_len = (self.note_symbols.len() - sym_start) as u32 - tag_len - link_len;
        let sym_offset = sym_start as u32;

        {
            let sym_end = sym_start + (tag_len + link_len + embed_len) as usize;
            let symbols_slice = &self.note_symbols[sym_start..sym_end];
            let (tag_ids, rest) = symbols_slice.split_at(tag_len as usize);
            let (link_ids, embed_ids) = rest.split_at(link_len as usize);
            self.graph.add_note_pre_interned_ids(
                path_id,
                tag_ids.iter().copied(),
                link_ids.iter().copied(),
                embed_ids.iter().copied(),
                &mut self.arena,
            );
        }
        self.ensure_node_tables();
        let extras = NoteRecord::into_extras(aliases, inline_fields, tasks);
        let record = NoteRecord::new(
            path_id,
            fm_offset,
            fm_len,
            sym_offset,
            tag_len,
            link_len,
            embed_len,
            extras,
            leaf_kind,
        );
        if let Some(slot) = existing_slot {
            let old = std::mem::replace(&mut self.notes[slot], record);
            self.release_record_spans(&old);
        } else {
            let slot = self.notes.len();
            self.notes.push(record);
            let pending_stamp = self.extra_timestamps.remove(&path_id).unwrap_or_default();
            self.timestamps.push(pending_stamp);
            self.observed_stamps.push(None);
            self.note_revisions.push(0);
            self.node_slots[path_id.index()] = slot as u32 + 1;
        }
        self.bump_note_revision(path_id);
        if !existed || aliases_changed {
            self.link_key_cache.invalidate();
        }
        self.tag_index.remove_note(&previous_tags, path_id);
        self.tag_index.add_note(&tags, path_id);
        if structure_changed {
            self.bump_structure_revision();
        }
        if tags_changed || links_changed || !existed {
            self.link_revision = self.link_revision.wrapping_add(1);
        }
        let old_path = self.pending_replacements.remove(path);
        let structural = structure_changed || old_path.is_some();
        self.change_sink.emit(
            VaultChange::new(
                path,
                if existed {
                    VaultChangeKind::Modified
                } else {
                    VaultChangeKind::Created
                },
            )
            .with_old_path(old_path)
            .with_flags(tags_changed, links_changed, structural),
        );
        self.maybe_compact_arenas();
    }

    /// Insert a hydrated note row (warm boot). The unified string arena and
    /// frontmatter pool are already loaded from the cache; symbol ids are
    /// copied directly from the row with zero per-note heap allocations for
    /// frontmatter or symbol lists, and no strings are re-interned.
    #[allow(clippy::too_many_arguments)]
    pub(crate) fn hydrate_note_row(
        &mut self,
        path: Option<&str>,
        known_path_id: Option<NodeId>,
        mut decoded: crate::note_record::DecodedNoteRow<'_>,
        mtime: Option<u64>,
        ctime: Option<u64>,
        stamp: Option<FileStamp>,
        preparsed_tags: Option<&[TagKey]>,
        scratch: &mut HydrateScratch,
    ) -> Result<(), postcard::Error> {
        if !decoded.symbol_bytes.len().is_multiple_of(4) {
            return Err(postcard::Error::DeserializeBadEncoding);
        }
        self.tags_clean = false;
        let path_id = match known_path_id {
            Some(id)
                if path.map_or_else(
                    || self.arena.get_string(id).is_some(),
                    |path| self.arena.get_string(id) == Some(path),
                ) =>
            {
                id
            }
            _ => match path {
                Some(path) => self.arena.get_or_insert(path),
                None => return Err(postcard::Error::DeserializeBadEncoding),
            },
        };
        let (fm_offset, fm_len) = match decoded.frontmatter.take() {
            Some(bytes) => {
                let start = self.fm_bytes.len();
                let end = start
                    .checked_add(bytes.len())
                    .ok_or(postcard::Error::DeserializeBadEncoding)?;
                let fm_offset =
                    u32::try_from(start).map_err(|_| postcard::Error::DeserializeBadEncoding)?;
                let fm_len =
                    u32::try_from(bytes.len()).map_err(|_| postcard::Error::DeserializeBadEncoding)?;
                let _ = end;
                self.fm_bytes.extend_from_slice(bytes);
                (fm_offset, fm_len)
            }
            None => (0, crate::note_record::FM_NONE),
        };
        let sym_start = self.note_symbols.len();
        if u32::try_from(sym_start).is_err() {
            return Err(postcard::Error::DeserializeBadEncoding);
        }
        let arena_len = self.arena.len();
        for chunk in decoded.symbol_bytes.as_chunks::<4>().0 {
            let raw = u32::from_le_bytes(*chunk);
            let id = NodeId::try_new(raw).ok_or(postcard::Error::DeserializeBadEncoding)?;
            if id.index() >= arena_len {
                return Err(postcard::Error::DeserializeBadEncoding);
            }
            self.note_symbols.push(id);
        }
        let total_symbols = decoded.symbol_bytes.len() / 4;
        if (decoded.tag_len as usize)
            .saturating_add(decoded.link_len as usize)
            .saturating_add(decoded.embed_len as usize)
            != total_symbols
        {
            return Err(postcard::Error::DeserializeBadEncoding);
        }
        let sym_offset = sym_start as u32;
        let tag_start = sym_start;
        let tag_end = tag_start + decoded.tag_len as usize;
        if preparsed_tags.is_none() {
            scratch.tags.clear();
            for &tag_id in &self.note_symbols[tag_start..tag_end] {
                let raw = tag_id.as_u32() as usize;
                if raw >= scratch.tag_keys.len() {
                    scratch.tag_keys.resize_with(raw + 1, || None);
                }
                if let Some(key) = scratch.tag_keys[raw].as_ref() {
                    scratch.tags.push(key.clone());
                    continue;
                }
                let Some(text) = self.arena.get_string(tag_id) else {
                    continue;
                };
                if let Ok(key) = TagKey::parse(text) {
                    scratch.tag_keys[raw] = Some(key.clone());
                    scratch.tags.push(key);
                }
            }
            if scratch.tags.len() > 1 {
                scratch.tags.sort_unstable();
                scratch.tags.dedup();
            }
        }
        let tags_slice: &[TagKey] = preparsed_tags.unwrap_or(&scratch.tags);
        let sym_end = sym_start + total_symbols;
        {
            let symbols_slice = &self.note_symbols[sym_start..sym_end];
            let (tag_ids, rest) = symbols_slice.split_at(decoded.tag_len as usize);
            let (link_ids, embed_ids) = rest.split_at(decoded.link_len as usize);
            self.graph.add_note_pre_interned_ids(
                path_id,
                tag_ids.iter().copied(),
                link_ids.iter().copied(),
                embed_ids.iter().copied(),
                &mut self.arena,
            );
        }
        self.ensure_node_tables();
        let record = NoteRecord::new(
            path_id,
            fm_offset,
            fm_len,
            sym_offset,
            decoded.tag_len,
            decoded.link_len,
            decoded.embed_len,
            decoded.extras.take(),
            decoded.leaf_kind,
        );
        let slot = self.notes.len();
        self.notes.push(record);
        self.node_slots[path_id.index()] = slot as u32 + 1;
        self.timestamps.push(CompactStamps::from_pair(mtime, ctime));
        self.observed_stamps.push(stamp);
        self.note_revisions.push(1);
        self.tag_index.add_note(tags_slice, path_id);
        self.structure_revision = self.structure_revision.wrapping_add(1);
        self.tree_revision = self.tree_revision.wrapping_add(1);
        self.link_revision = self.link_revision.wrapping_add(1);
        Ok(())
    }

    /// Replay asset relationships from the persisted note metadata.
    ///
    /// Warm boot hydrates notes from redb while the asset index starts empty,
    /// so per-note registration during `populate_vault` resolves nothing and
    /// every asset is reported as an orphan. Call this after the assets exist
    /// (i.e. after `reconcile_assets` / `reconcile_assets_from_disk`).
    pub fn rebuild_asset_relationships(&mut self) {
        let notes: Vec<(&str, crate::MetadataRef<'_>)> = self
            .notes
            .iter()
            .map(|record| {
                let path = self
                    .arena
                    .get_string(record.node_id())
                    .expect("metadata note ID is interned");
                (
                    path,
                    record.resolved(&self.arena, &self.fm_bytes, &self.note_symbols),
                )
            })
            .collect();
        self.asset_index.rebuild_relationships(&notes);
        self.change_sink
            .emit(VaultChange::new(String::new(), VaultChangeKind::Metadata));
    }

    pub fn add_note(&mut self, path: &str, content: &str) {
        let (mut meta, blob, bounds, markers) = {
            let mut encoder = FrontmatterEncoder::new(&mut self.frontmatter_pool);
            let extracted = extract_metadata_with_sink(content, &mut encoder);
            let blob = extracted.has_frontmatter.then(|| {
                let (blob, _) = encoder.into_parts();
                blob
            });
            (extracted.meta, blob, extracted.bounds, extracted.markers)
        };
        meta.frontmatter = blob;
        meta.leaf_kind =
            classify_document_with_bounds(Path::new(path), Some(content), bounds, markers);
        self.add_note_metadata(path, meta);
    }

    pub fn frontmatter_pool(&self) -> &FrontmatterPool {
        &self.frontmatter_pool
    }
    pub fn frontmatter_pool_mut(&mut self) -> &mut FrontmatterPool {
        &mut self.frontmatter_pool
    }

    /// Count of strings interned in the vault's unified symbol arena.
    pub fn interned_string_count(&self) -> usize {
        self.arena.len()
    }

    /// Resolve a unified symbol-arena id to its string.
    pub fn interned_string(&self, id: u32) -> Option<&str> {
        NodeId::try_new(id).and_then(|id| self.arena.get_string(id))
    }

    /// Look up the unified symbol-arena id for an already-interned string.
    pub fn interned_id(&self, value: &str) -> Option<u32> {
        self.arena.get_id(value).map(NodeId::as_u32)
    }

    pub fn frontmatter_pairs<B: AsRef<[u8]> + ?Sized>(
        &self,
        blob: &B,
    ) -> Result<Vec<(String, TypedValue)>, basalt_types::FrontmatterDecodeError> {
        decode_frontmatter_pairs(blob.as_ref(), &self.frontmatter_pool)
    }

    pub fn remove_note(&mut self, path: &str) {
        // Membership derives from `node_slots` (ADR-0140 §17): removing
        // a note the vault does not hold (a watcher ghost, a duplicate
        // cleanup pass) is a true no-op — no asset scan, no revision bump,
        // no change emit. A path merely interned in the arena as a link
        // target is not a note and stays untouched.
        let Some(id) = self.arena.get_id(path) else {
            return;
        };
        let Some(slot) = self.note_slot(id) else {
            return;
        };
        self.tags_clean = false;
        self.asset_index.remove_note_references(path);
        let tags = crate::tag_index::tag_keys_iter(
            self.notes[slot]
                .tag_slices(&self.arena, &self.note_symbols)
                .iter(),
        );
        let removed = self.notes.swap_remove(slot);
        self.timestamps.swap_remove(slot);
        self.observed_stamps.swap_remove(slot);
        self.note_revisions.swap_remove(slot);
        self.release_record_spans(&removed);
        let removed_id = removed.node_id();
        self.node_slots[removed_id.index()] = 0;
        if slot < self.notes.len() {
            let moved_id = self.notes[slot].node_id();
            self.node_slots[moved_id.index()] = slot as u32 + 1;
        }
        self.graph.remove_note(path, &mut self.arena);
        self.tag_index.remove_note(&tags, id);
        self.link_key_cache.invalidate();
        self.bump_structure_revision();
        self.link_revision = self.link_revision.wrapping_add(1);
        self.change_sink
            .emit(VaultChange::new(path, VaultChangeKind::Removed).with_flags(true, true, true));
        self.maybe_compact_arenas();
    }

    /// Record the exact on-disk stamp observed while indexing/reading `path`.
    pub(crate) fn set_observed_stamp(&mut self, path: &str, stamp: Option<FileStamp>) {
        let Some(slot) = self.note_slot_for_path(path) else {
            return;
        };
        self.observed_stamps[slot] = stamp;
    }

    /// Exact stamp observed for a note, when one was carried from indexing or
    /// warm hydration.
    #[cfg(test)]
    pub(crate) fn observed_stamp(&self, path: &str) -> Option<FileStamp> {
        let slot = self.note_slot_for_path(path)?;
        self.observed_stamps.get(slot).copied().flatten()
    }

    /// Exact observed stamp for an interned note id.
    pub(crate) fn observed_stamp_for_id(&self, id: NodeId) -> Option<FileStamp> {
        let slot = self.note_slot(id)?;
        self.observed_stamps.get(slot).copied().flatten()
    }

    #[inline]
    fn note_slot_for_path(&self, path: &str) -> Option<usize> {
        let id = self.arena.get_id(path)?;
        self.note_slot(id)
    }

    pub fn get_timestamps(&self, path: &str) -> Option<(Option<u64>, Option<u64>)> {
        let id = self.arena.get_id(path)?;
        let stamp = match self.note_slot(id) {
            Some(slot) => *self.timestamps.get(slot)?,
            None => *self.extra_timestamps.get(&id)?,
        };
        (!stamp.is_empty()).then(|| stamp.as_pair())
    }

    /// Timestamp lookup for callers that already hold the note's interned id
    /// (e.g. warm-tree building over `notes()`), avoiding a second arena hash.
    pub(crate) fn timestamps_for_id(&self, id: NodeId) -> Option<(Option<u64>, Option<u64>)> {
        let stamp = match self.note_slot(id) {
            Some(slot) => *self.timestamps.get(slot)?,
            None => *self.extra_timestamps.get(&id)?,
        };
        (!stamp.is_empty()).then(|| stamp.as_pair())
    }

    fn timestamps_entry(&self, id: NodeId) -> CompactStamps {
        match self.note_slot(id) {
            Some(slot) => self.timestamps[slot],
            None => self.extra_timestamps.get(&id).copied().unwrap_or_default(),
        }
    }

    fn set_timestamps_entry(&mut self, id: NodeId, next: CompactStamps) {
        match self.note_slot(id) {
            Some(slot) => self.timestamps[slot] = next,
            None => {
                if next.is_empty() {
                    self.extra_timestamps.remove(&id);
                } else {
                    self.extra_timestamps.insert(id, next);
                }
            }
        }
    }

    pub fn set_timestamps(&mut self, path: &str, mtime: Option<u64>, ctime: Option<u64>) {
        let id = self.arena.get_or_insert(path);
        self.ensure_node_tables();
        let next = CompactStamps::from_pair(mtime, ctime);
        let previous = self.timestamps_entry(id);
        if previous != next {
            self.set_timestamps_entry(id, next);
            self.bump_note_revision(id);
            // Timestamp-only change: the tree payload refresh needs to see it,
            // but the candidate set (and thus the suggest cache) is unchanged.
            self.tree_revision = self.tree_revision.wrapping_add(1);
            self.change_sink
                .emit(VaultChange::new(path, VaultChangeKind::Metadata).with_mtime(mtime));
        }
    }

    pub fn get_mtime(&self, path: &str) -> Option<u64> {
        self.get_timestamps(path).and_then(|(m, _)| m)
    }

    pub fn get_ctime(&self, path: &str) -> Option<u64> {
        self.get_timestamps(path).and_then(|(_, c)| c)
    }

    pub fn set_mtime(&mut self, path: &str, mtime: u64) {
        let id = self.arena.get_or_insert(path);
        self.ensure_node_tables();
        let old = self.timestamps_entry(id);
        let next = CompactStamps {
            mtime: CompactStamps::encode(Some(mtime)),
            ctime: old.ctime,
        };
        if old != next {
            self.set_timestamps_entry(id, next);
            self.bump_note_revision(id);
            self.tree_revision = self.tree_revision.wrapping_add(1);
        }
    }

    pub fn set_ctime(&mut self, path: &str, ctime: u64) {
        let id = self.arena.get_or_insert(path);
        self.ensure_node_tables();
        let old = self.timestamps_entry(id);
        let next = CompactStamps {
            mtime: old.mtime,
            ctime: CompactStamps::encode(Some(ctime)),
        };
        if old != next {
            self.set_timestamps_entry(id, next);
            self.bump_note_revision(id);
            self.tree_revision = self.tree_revision.wrapping_add(1);
        }
    }

    /// Incoming-link count for an indexed note. The suggestion ranker uses this
    /// as its popularity signal; the graph stays private to the vault.
    pub fn note_backlinks(&self, id: NodeId) -> u32 {
        self.graph
            .get_back_links(id)
            .map_or(0, |links| links.len() as u32)
    }

    fn bump_structure_revision(&mut self) {
        self.structure_revision = self.structure_revision.wrapping_add(1);
        self.tree_revision = self.tree_revision.wrapping_add(1);
    }

    /// Structural (candidate-set) revision: advances on path/kind/folder
    /// changes, never on timestamp-only updates. Used by cache keys that only
    /// depend on what can be suggested (e.g. `SuggestCacheKey`).
    #[must_use]
    pub fn structure_revision(&self) -> u64 {
        self.structure_revision
    }

    fn bump_note_revision(&mut self, id: NodeId) {
        if let Some(slot) = self.note_slot(id) {
            if let Some(revision) = self.note_revisions.get_mut(slot) {
                *revision = revision.wrapping_add(1);
            }
        }
    }

    /// Current per-note revision for `path` (ADR-0140 §15), or `None` when
    /// the vault holds no revision for it (unknown note, or a restored
    /// vault that has not been edited since the restore).
    #[must_use]
    pub fn note_revision(&self, path: &str) -> Option<u64> {
        let slot = self.note_slot_for_path(path)?;
        self.note_revisions.get(slot).copied()
    }

    pub fn graph_revision(&self) -> VaultGraphRevision {
        VaultGraphRevision {
            note_revision: self.tree_revision,
            link_revision: self.link_revision,
            asset_revision: self.asset_index.revision(),
        }
    }

    /// (id, path, metadata) for every indexed note — the Vault-owned metadata
    /// table defines note membership, and each ID has its canonical path interned.
    pub fn notes(&self) -> impl Iterator<Item = (NodeId, &str, crate::MetadataRef<'_>)> {
        self.notes.iter().map(|record| {
            let id = record.node_id();
            let path = self
                .arena
                .get_string(id)
                .expect("metadata note ID is interned");
            (
                id,
                path,
                record.resolved(&self.arena, &self.fm_bytes, &self.note_symbols),
            )
        })
    }

    /// Persist/hydration accessor over the compact records. `node_id` is not
    /// re-serialized (it is rebuilt from the arena on restore).
    pub(crate) fn note_records(&self) -> impl Iterator<Item = (NodeId, &str, &NoteRecord)> {
        self.notes.iter().map(|record| {
            let id = record.node_id();
            let path = self
                .arena
                .get_string(id)
                .expect("metadata note ID is interned");
            (id, path, record)
        })
    }

    /// Path for an interned note id, if any.
    pub fn note_path(&self, id: NodeId) -> Option<&str> {
        self.arena
            .get_string(id)
            .filter(|_| self.note_slot(id).is_some())
    }

    pub fn prune_orphan_tags(&mut self) {
        if self.tags_clean {
            return;
        }
        self.graph.prune_orphan_tags();
        self.tags_clean = true;
        self.link_revision = self.link_revision.wrapping_add(1);
        self.change_sink.emit(
            VaultChange::new(String::new(), VaultChangeKind::Metadata)
                .with_flags(true, false, false),
        );
    }

    /// All cached document paths — the real files parsed into the graph.
    /// Tag nodes and dangling wikilink targets are interned in the arena but
    /// never land here, so this is the authoritative "which notes exist" list.
    pub fn note_paths(&self) -> Vec<String> {
        self.notes
            .iter()
            .filter_map(|record| self.arena.get_string(record.node_id()).map(str::to_owned))
            .collect()
    }

    /// Document paths equal to `prefix` or nested beneath it. Used for folder
    /// delete / move / rename bookkeeping where every cached descendant must
    /// be enumerated alongside the folder itself.
    pub fn paths_under(&self, prefix: &str) -> Vec<String> {
        let boundary = format!("{prefix}/");
        self.note_paths()
            .into_iter()
            .filter(|p| p == prefix || p.starts_with(&boundary))
            .collect()
    }

    pub fn note_count(&self) -> usize {
        self.notes.len()
    }

    pub fn all_tags(&self) -> Vec<String> {
        self.tag_index
            .counts()
            .map(|(key, _, _)| key.to_string())
            .collect()
    }

    /// Every canonical tag with its direct and subtree note counts, most-used
    /// first (`recursive`), then by key — feeds the Tags pane.
    pub fn tag_counts(&self) -> Vec<(String, u64, u64)> {
        let mut out: Vec<(String, u64, u64)> = self
            .tag_index
            .counts()
            .map(|(key, direct, recursive)| (key.to_string(), direct, recursive))
            .collect();
        out.sort_by(|a, b| b.2.cmp(&a.2).then_with(|| a.0.cmp(&b.0)));
        out
    }

    /// Canonical keys starting with `prefix`, most-used first — autocomplete.
    pub fn tag_suggestions(&self, prefix: &str, limit: usize) -> Vec<String> {
        let canonical = prefix.trim().to_lowercase();
        self.tag_index
            .prefix(&canonical, limit)
            .into_iter()
            .map(|(key, _)| key.to_string())
            .collect()
    }

    /// Note paths carrying exactly `key` (no children), for rename and the
    /// tag browser. Unknown or invalid keys yield an empty list.
    pub fn tag_notes(&self, key: &str) -> Vec<String> {
        let Ok(key) = TagKey::parse(key) else {
            return Vec::new();
        };
        self.tag_index
            .notes(key.as_str())
            .iter()
            .filter_map(|id| self.arena.get_string(*id).map(str::to_owned))
            .collect()
    }

    /// Note paths carrying `key` or any child tag, for a group's browse scope.
    /// Unknown or invalid keys yield an empty list.
    pub fn tag_notes_including_children(&self, key: &str) -> Vec<String> {
        let Ok(key) = TagKey::parse(key) else {
            return Vec::new();
        };
        self.tag_index
            .subtree_notes(key.as_str())
            .iter()
            .filter_map(|id| self.arena.get_string(*id).map(str::to_owned))
            .collect()
    }

    /// Note paths carrying any strict descendant tag under `"{key}/"`.
    /// Preserves notes carrying both the parent tag `key` and a child tag
    /// `key/sub` (unlike set-subtracting `tag_notes(key)`).
    pub fn tag_descendant_notes(&self, key: &str) -> Vec<String> {
        let Ok(key) = TagKey::parse(key) else {
            return Vec::new();
        };
        let prefix = format!("{}/", key.as_str());
        let mut ids: Vec<NodeId> = Vec::new();
        for (tag, _) in self.tag_index.prefix(&prefix, usize::MAX) {
            ids.extend_from_slice(self.tag_index.notes(tag));
        }
        ids.sort_unstable();
        ids.dedup();
        ids.into_iter()
            .filter_map(|id| self.arena.get_string(id).map(str::to_owned))
            .collect()
    }

    pub fn metadata(&self, path: &str) -> Option<crate::MetadataRef<'_>> {
        let id = self.note_id_for_path(path)?;
        let slot = self.note_slot(id)?;
        Some(
            self.notes[slot].resolved(&self.arena, &self.fm_bytes, &self.note_symbols),
        )
    }

    /// Owned [`FileMetadata`] snapshot for compatibility seams that need the
    /// parser DTO (write lane, plugin ports, tests).
    pub fn file_metadata(&self, path: &str) -> Option<FileMetadata> {
        self.metadata(path).map(|meta| meta.to_file_metadata())
    }

    /// Notes carrying no tag at all. A note whose only tags are rejected by
    /// the identity layer counts as untagged, because no surface can show it.
    pub fn untagged_notes(&self) -> Vec<String> {
        self.notes
            .iter()
            .filter(|record| {
                crate::tag_index::tag_keys_iter(
                    record.tag_slices(&self.arena, &self.note_symbols).iter(),
                )
                .is_empty()
            })
            .filter_map(|record| self.arena.get_string(record.node_id()).map(str::to_owned))
            .collect()
    }

    /// Notes carrying no tag at all, counted without materializing their
    /// paths — the hygiene footer needs the number, not the transfer.
    pub fn untagged_count(&self) -> u64 {
        self.notes
            .iter()
            .filter(|record| {
                crate::tag_index::tag_keys_iter(
                    record.tag_slices(&self.arena, &self.note_symbols).iter(),
                )
                .is_empty()
            })
            .count() as u64
    }

    /// `(distinct tags, tags used by exactly one note)` for the hygiene view.
    pub fn tag_hygiene(&self) -> (u64, u64) {
        let mut total = 0u64;
        let mut singletons = 0u64;
        for (_, direct, _) in self.tag_index.counts() {
            total += 1;
            if direct == 1 {
                singletons += 1;
            }
        }
        (total, singletons)
    }

    /// Note names + paths whose filename starts with `prefix`, ranked by usage
    /// (most-backlinked first, then name) — feeds the wikilink autocomplete.
    /// Usage = number of notes that link to the target (Obsidian's "linked"
    /// ordering intent): frequently-cited notes surface before rarely-cited ones.
    pub fn link_suggestions(&self, prefix: &str) -> Vec<(String, String)> {
        let prefix_lower = prefix.to_lowercase();
        let mut out: Vec<(String, String, u64)> = self
            .note_paths()
            .into_iter()
            .filter(|p| p.ends_with(".md"))
            .filter_map(|path_str| {
                let name = Path::new(&path_str).file_name()?.to_str()?.to_string();
                if !name.to_lowercase().starts_with(&prefix_lower) {
                    return None;
                }
                let usage = self
                    .arena
                    .get_id(&path_str)
                    .and_then(|id| self.graph.get_back_links(id))
                    .map_or(0, |s| s.len()) as u64;
                Some((name, path_str, usage))
            })
            .collect();
        out.sort_by(|a, b| {
            b.2.cmp(&a.2)
                .then_with(|| a.0.to_lowercase().cmp(&b.0.to_lowercase()))
        });
        out.into_iter()
            .map(|(name, path, _)| (name, path))
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_vault_push_api() {
        let mut vault = Vault::new();

        vault.add_note("a.md", "This is a link to [[b.md]]");
        vault.add_note("b.md", "Links: [[a.md]], [[c.md]]");

        let id_a = vault.arena.get_id("a.md").expect("a.md should be in arena");
        let id_b = vault.arena.get_id("b.md").expect("b.md should be in arena");
        let id_c = vault.arena.get_id("c.md").expect("c.md should be in arena");

        let fwd_a = vault
            .graph
            .get_forward_links(id_a)
            .expect("a.md should have forward links");
        assert!(fwd_a.contains(&id_b), "a.md should link to b.md");

        let back_b = vault
            .graph
            .get_back_links(id_b)
            .expect("b.md should have back links");
        assert!(
            back_b.contains(&id_a),
            "b.md should have backlink from a.md"
        );

        let fwd_b = vault
            .graph
            .get_forward_links(id_b)
            .expect("b.md should have forward links");
        assert!(fwd_b.contains(&id_a), "b.md should link to a.md");
        assert!(fwd_b.contains(&id_c), "b.md should link to c.md");
    }

    #[test]
    fn change_sink_reports_each_mutation() {
        use std::sync::{Arc, Mutex};

        let mut vault = Vault::new();
        let changes = Arc::new(Mutex::new(Vec::new()));
        let sink = Arc::clone(&changes);
        vault.set_change_sink(Arc::new(move |change| {
            sink.lock().unwrap().push(change);
        }));

        vault.add_note("a.md", "#one [[b]]");
        vault.add_note("a.md", "#two [[b]]");
        vault.remove_note("a.md");

        let changes = changes.lock().unwrap();
        assert_eq!(changes.len(), 3, "create, edit, remove each notify once");
        assert_eq!(changes[0].kind(), basalt_types::VaultChangeKind::Created);
        assert_eq!(changes[1].kind(), basalt_types::VaultChangeKind::Modified);
        assert_eq!(changes[2].kind(), basalt_types::VaultChangeKind::Removed);
        assert_eq!(changes[0].path, "a.md");
    }

    #[test]
    fn replacement_reports_the_old_path() {
        use std::sync::{Arc, Mutex};

        let mut vault = Vault::new();
        let changes = Arc::new(Mutex::new(Vec::new()));
        let sink = Arc::clone(&changes);
        vault.set_change_sink(Arc::new(move |change| {
            sink.lock().unwrap().push(change);
        }));

        vault.replace_path("old.md", "folder/new.md");
        vault.add_note("folder/new.md", "body");

        let changes = changes.lock().unwrap();
        assert_eq!(changes.len(), 1);
        assert_eq!(changes[0].old_path.as_deref(), Some("old.md"));
        assert!(changes[0].structural());
    }

    #[test]
    fn prose_change_has_no_derived_flags() {
        use std::sync::{Arc, Mutex};

        let mut vault = Vault::new();
        let changes = Arc::new(Mutex::new(Vec::new()));
        let sink = Arc::clone(&changes);
        vault.set_change_sink(Arc::new(move |change| {
            sink.lock().unwrap().push(change);
        }));

        vault.add_note("a.md", "#topic\nfirst");
        vault.add_note("a.md", "#topic\nsecond");

        let changes = changes.lock().unwrap();
        assert_eq!(changes.len(), 2);
        assert!(!changes[1].tags_changed());
        assert!(!changes[1].links_changed());
        assert!(!changes[1].structural());
    }

    #[test]
    fn prose_edits_leave_link_revision_alone() {
        let mut vault = Vault::new();
        vault.add_note("a.md", "#topic\nfirst draft");
        let before = vault.graph_revision();

        vault.add_note("a.md", "#topic\nsecond draft, same tag");

        let after = vault.graph_revision();
        assert_eq!(before.link_revision, after.link_revision);
        assert_eq!(before.note_revision, after.note_revision);
    }

    #[test]
    fn canvas_card_tags_reach_the_tag_index() {
        let mut vault = Vault::new();
        vault.add_note(
            "board.canvas",
            r#"{"nodes":[{"id":"1","type":"text","text":"check #ideas"}]}"#,
        );
        assert_eq!(
            vault.tag_notes("ideas"),
            vec!["board.canvas".to_string()],
            "card text tags are part of the vault tag index"
        );
    }

    #[test]
    fn tag_change_bumps_link_revision_without_touching_structure() {
        let mut vault = Vault::new();
        vault.add_note("a.md", "#one");
        let before = vault.graph_revision();

        vault.add_note("a.md", "#two");

        let after = vault.graph_revision();
        assert!(after.link_revision > before.link_revision);
        assert_eq!(before.note_revision, after.note_revision);
    }

    #[test]
    fn frontmatter_pairs_returns_corrupt_blob_error() {
        let vault = Vault::new();
        assert!(vault
            .frontmatter_pairs(&[][..])
            .is_err());
    }

    #[test]
    fn link_suggestions_rank_by_backlink_count_then_name() {
        let mut vault = Vault::new();
        // `target.md` is linked by two notes; `other.md` by one; `unused.md` by none.
        vault.add_note("target.md", "body");
        vault.add_note("other.md", "body");
        vault.add_note("unused.md", "body");
        vault.add_note("alpha.md", "[[target.md]]");
        vault.add_note("beta.md", "[[target.md]]");
        vault.add_note("gamma.md", "[[other.md]]");

        // Prefix `t` matches only `target.md`.
        let suggestions = vault.link_suggestions("t");
        assert_eq!(
            suggestions,
            vec![("target.md".to_string(), "target.md".to_string())],
            "single prefix match still surfaces"
        );

        // Broad prefix: most-backlinked first, ties broken alphabetically.
        let suggestions = vault.link_suggestions("");
        let names: Vec<&str> = suggestions.iter().map(|(n, _)| n.as_str()).collect();
        assert_eq!(
            names,
            vec![
                "target.md",
                "other.md",
                "alpha.md",
                "beta.md",
                "gamma.md",
                "unused.md"
            ],
            "usage (backlink count) desc, then name asc"
        );
    }

    #[test]
    fn tag_index_tracks_children_and_prunes_on_remove() {
        let mut vault = Vault::new();
        vault.add_note(
            "a.md",
            "---\ntags: [mainframe, mainframe/test]\n---\n#topic\n",
        );
        vault.add_note("b.md", "---\ntags: [mainframe/test/ascii]\n---\nbody\n");

        fn count(vault: &Vault, key: &str) -> Option<(u64, u64)> {
            vault
                .tag_counts()
                .into_iter()
                .find(|(tag, _, _)| tag == key)
                .map(|(_, direct, recursive)| (direct, recursive))
        }
        assert_eq!(
            count(&vault, "mainframe"),
            Some((1, 2)),
            "parent counts the child note"
        );
        assert_eq!(count(&vault, "mainframe/test"), Some((1, 2)));
        assert_eq!(count(&vault, "mainframe/test/ascii"), Some((1, 1)));
        assert_eq!(vault.tag_notes("mainframe"), vec!["a.md".to_string()]);
        assert_eq!(
            vault.tag_notes_including_children("mainframe"),
            vec!["a.md".to_string(), "b.md".to_string()],
            "a group browse includes the child tag's notes"
        );
        assert_eq!(
            vault.tag_suggestions("mainframe/t", 10),
            vec![
                "mainframe/test".to_string(),
                "mainframe/test/ascii".to_string()
            ]
        );

        vault.remove_note("b.md");
        assert_eq!(count(&vault, "mainframe"), Some((1, 1)));
        assert_eq!(
            count(&vault, "mainframe/test/ascii"),
            None,
            "pruned with its last holder"
        );
    }

    #[test]
    fn graph_revision_tracks_note_and_asset_changes() {
        let mut vault = Vault::new();
        let initial = vault.graph_revision();

        vault.add_note("note.md", "# topic\n[[target]]");
        let after_note = vault.graph_revision();
        assert_ne!(after_note.note_revision, initial.note_revision);
        assert_eq!(
            after_note.asset_revision, initial.asset_revision,
            "a note whose references resolve to no asset must not bump the asset revision"
        );

        vault.asset_index.upsert(basalt_types::AssetInfo {
            path: "image.png".into(),
            file_type: basalt_types::FileType::Image,
            mime_type: "image/png".into(),
            size_bytes: 0,
            content_hash: None,
            width: None,
            height: None,
            embeds_by: Vec::new().into(),
            linked_by: Vec::new().into(),
        });
        assert_ne!(
            vault.graph_revision().asset_revision,
            after_note.asset_revision
        );
    }

    #[test]
    fn frontmatter_and_body_tag_yield_one_tag() {
        let mut vault = Vault::new();
        vault.add_note("notes/a.md", "---\ntags: [\"#work\"]\n---\n#work\n");
        assert_eq!(vault.all_tags(), vec!["work".to_string()]);
    }

    #[test]
    fn per_note_revision_bumps_on_same_count_tag_and_link_edits() {
        let mut vault = Vault::new();
        vault.add_note("a.md", "#one\n[[b]]");
        let before = vault.note_revision("a.md").expect("revision after add");

        // Same tag count, different tag.
        vault.add_note("a.md", "#two\n[[b]]");
        let after_tag = vault
            .note_revision("a.md")
            .expect("revision after tag edit");
        assert_ne!(before, after_tag, "same-count tag edit must bump");

        // Same link count, different link target.
        vault.add_note("a.md", "#two\n[[c]]");
        let after_link = vault
            .note_revision("a.md")
            .expect("revision after link edit");
        assert_ne!(after_tag, after_link, "same-count link edit must bump");

        // An unrelated note keeps its own revision.
        vault.add_note("b.md", "body");
        let b_rev = vault.note_revision("b.md").expect("b revision");
        vault.add_note("a.md", "#two\n[[c]]\nmore prose");
        assert_eq!(vault.note_revision("b.md"), Some(b_rev));
    }

    #[test]
    fn ghost_removal_is_a_true_no_op() {
        use std::sync::{Arc, Mutex};

        let mut vault = Vault::new();
        let changes = Arc::new(Mutex::new(Vec::new()));
        let sink = Arc::clone(&changes);
        vault.set_change_sink(Arc::new(move |change| {
            sink.lock().unwrap().push(change);
        }));
        vault.add_note("a.md", "![[photo.png]]");
        vault.asset_index.upsert(basalt_types::AssetInfo {
            path: "photo.png".into(),
            file_type: basalt_types::FileType::Image,
            mime_type: "image/png".into(),
            size_bytes: 3,
            content_hash: None,
            width: None,
            height: None,
            embeds_by: Vec::new().into(),
            linked_by: Vec::new().into(),
        });
        let revision_before = vault.graph_revision();
        let asset_revision_before = vault.asset_index.revision();
        let emits_before = changes.lock().unwrap().len();

        vault.remove_note("ghost.md");
        vault.remove_asset("ghost.png");

        assert_eq!(vault.graph_revision(), revision_before);
        assert_eq!(vault.asset_index.revision(), asset_revision_before);
        assert_eq!(
            changes.lock().unwrap().len(),
            emits_before,
            "ghost removals must not emit"
        );
        assert_eq!(
            vault.asset_index.get("photo.png").unwrap().embeds_by,
            vec!["a.md"],
            "live references are untouched by ghost removals"
        );
    }

    #[test]
    fn prune_after_end_note_batch_is_a_no_op() {
        use std::sync::{Arc, Mutex};

        let mut vault = Vault::new();
        let changes = Arc::new(Mutex::new(Vec::new()));
        let sink = Arc::clone(&changes);
        vault.set_change_sink(Arc::new(move |change| {
            sink.lock().unwrap().push(change);
        }));
        vault.begin_note_batch();
        vault.add_note("a.md", "---\ntags: [work]\n---\nbody");
        vault.end_note_batch();
        let revision_before = vault.graph_revision();
        let emits_before = changes.lock().unwrap().len();

        vault.prune_orphan_tags();

        assert_eq!(vault.graph_revision(), revision_before);
        assert_eq!(
            changes.lock().unwrap().len(),
            emits_before,
            "hydration's trailing prune must not duplicate prune/bump/emit"
        );
    }

    #[test]
    fn asset_arriving_after_note_flushes_pending_embed_and_dropped_embed_clears() {
        let mut vault = Vault::new();
        vault.add_note("note.md", "![[photo.png]]");
        assert!(
            vault.asset_index.get("photo.png").is_none(),
            "no asset row yet"
        );

        vault.upsert_asset(basalt_types::AssetInfo {
            path: "photo.png".into(),
            file_type: basalt_types::FileType::Image,
            mime_type: "image/png".into(),
            size_bytes: 3,
            content_hash: None,
            width: None,
            height: None,
            embeds_by: Vec::new().into(),
            linked_by: Vec::new().into(),
        });
        assert_eq!(
            vault.asset_index.get("photo.png").unwrap().embeds_by,
            vec!["note.md"],
            "the pending embed flushes when the asset registers"
        );

        vault.add_note("note.md", "no embeds left");
        assert!(
            vault
                .asset_index
                .get("photo.png")
                .unwrap()
                .embeds_by
                .is_empty(),
            "re-registering the note without the embed drops the reverse ref"
        );
    }
    #[test]
    fn timestamp_only_updates_keep_candidate_structure_revision_stable() {
        let mut vault = Vault::new();
        vault.add_note("a.md", "first body");
        let content_before = vault.content_revision();
        let structure_before = vault.structure_revision();
        let graph_before = vault.graph_revision();

        vault.set_timestamps("a.md", Some(10), Some(20));
        assert_eq!(
            vault.content_revision(),
            content_before,
            "timestamp-only updates must not advance the suggest cache revision"
        );
        assert_eq!(vault.structure_revision(), structure_before);
        assert_ne!(
            vault.graph_revision().note_revision,
            graph_before.note_revision,
            "tree payload revision still tracks timestamp changes"
        );

        // Content-only autosave: same leaf kind/tags with refreshed timestamps.
        vault.add_note("a.md", "second body");
        vault.set_timestamps("a.md", Some(11), Some(21));
        assert_eq!(vault.content_revision(), content_before);

        // Structural change (new path) still advances the suggest key.
        vault.add_note("b.md", "new note");
        assert_ne!(vault.content_revision().note_revision, structure_before);
    }

    fn assert_packed_arena_invariants(vault: &Vault) {
        assert_eq!(vault.timestamps.len(), vault.notes.len());
        assert_eq!(vault.observed_stamps.len(), vault.notes.len());
        assert_eq!(vault.note_revisions.len(), vault.notes.len());
        assert!(vault.node_slots.len() >= vault.arena.len());
        let mut fm_live = 0usize;
        let mut sym_live = 0usize;
        for (slot, record) in vault.notes.iter().enumerate() {
            let note_id = record.node_id();
            assert_eq!(vault.node_slots[note_id.index()], slot as u32 + 1);
            let path = vault.arena.get_string(note_id).expect("note path interned");
            let meta = vault.metadata(path).expect("metadata present");
            if record.fm_len != crate::note_record::FM_NONE {
                let bytes = record.fm_bytes(&vault.fm_bytes).expect("frontmatter span");
                fm_live += bytes.len();
                assert_eq!(meta.frontmatter(), Some(bytes));
            }
            let symbols = record.symbol_slice(&vault.note_symbols);
            assert_eq!(symbols.len(), record.symbol_count());
            sym_live += symbols.len();
            for &sym in symbols {
                assert!(vault.arena.get_string(sym).is_some(), "symbol in arena");
            }
            let fwd = vault.graph.get_forward_links(note_id).unwrap_or(&[]);
            for link in meta.links().iter() {
                let id = vault.arena.get_id(link).expect("link interned");
                assert!(fwd.contains(&id), "forward link edge for {link}");
                assert!(
                    vault.graph.get_back_links(id).unwrap_or(&[]).contains(&note_id),
                    "backlink for {link}"
                );
            }
            for embed in meta.embeds().iter() {
                let id = vault.arena.get_id(embed).expect("embed interned");
                assert!(fwd.contains(&id), "forward embed edge for {embed}");
                assert!(vault.graph.get_back_links(id).unwrap_or(&[]).contains(&note_id));
            }
            for tag in meta.tags().iter() {
                let key = TagKey::parse(tag).expect("canonical tag");
                let leaf = format!("#{}", key.as_str());
                let leaf_id = vault.arena.get_id(&leaf).expect("tag leaf interned");
                assert!(fwd.contains(&leaf_id), "forward tag edge for {tag}");
                assert!(vault.graph.get_back_links(leaf_id).unwrap_or(&[]).contains(&note_id));
                assert!(
                    vault.tag_notes(key.as_str()).iter().any(|p| p == path),
                    "tag index contains {path} for {tag}"
                );
            }
        }
        assert_eq!(vault.fm_bytes.len() - fm_live, vault.fm_dead_bytes);
        assert_eq!(vault.note_symbols.len() - sym_live, vault.sym_dead_slots);
    }

    #[test]
    fn packed_arena_edit_remove_compaction_preserves_invariants() {
        let mut vault = Vault::new();
        vault.add_note("b.md", "---\ntitle: B\n---\n[[a.md]] #betatag");
        vault.add_note("c.md", "---\ntitle: C\n---\n[[a.md]] #gammatag");

        let mut tags_line = String::new();
        for i in 0..100 {
            if i > 0 {
                tags_line.push_str(", ");
            }
            tags_line.push_str(&format!("tagx{i}"));
        }
        for i in 0..220 {
            let link = if i % 2 == 0 { "b.md" } else { "c.md" };
            let content = format!(
                "---\ntitle: Iter {i}\nbody: {}\ntags: [{}]\n---\n[[{}]] ![[img.png]]",
                "p".repeat(400),
                tags_line,
                link
            );
            vault.add_note("a.md", &content);
            if i % 25 == 0 {
                assert_packed_arena_invariants(&vault);
            }
        }
        assert_packed_arena_invariants(&vault);
        let meta = vault.metadata("a.md").expect("a metadata");
        assert_eq!(meta.tags().len(), 100);
        assert_eq!(meta.links().to_string_vec(), vec!["c.md"]);
        assert_eq!(meta.embeds().to_string_vec(), vec!["img.png"]);
        // Bounded auto-compaction kept both packed arenas well under the
        // total appended history (~286 KiB frontmatter / ~22k symbols).
        assert!(vault.fm_dead_bytes < 64 * 1024, "dead fm bounded");
        assert!(vault.fm_bytes.len() < 100 * 1024, "fm arena compacted");
        assert!(vault.sym_dead_slots < 16 * 1024, "dead symbols bounded");
        assert!(vault.note_symbols.len() < 17_000, "symbol arena compacted");

        let b_rev = vault.note_revision("b.md").expect("b revision");
        vault.remove_note("b.md");
        assert_eq!(vault.note_revision("b.md"), None);
        assert_eq!(vault.note_revision("c.md"), Some(1));
        assert!(b_rev > 0);
        assert_packed_arena_invariants(&vault);

        vault.remove_note("a.md");
        assert!(vault.tag_notes("tagx0").is_empty());
        assert_packed_arena_invariants(&vault);

        // Explicit compaction re-anchors every surviving record tightly.
        vault.compact_arenas();
        assert_eq!(vault.fm_dead_bytes, 0);
        assert_eq!(vault.sym_dead_slots, 0);
        assert_packed_arena_invariants(&vault);

        vault.add_note(
            "d.md",
            "---\ntitle: D\ntags: [delta]\n---\n[[c.md]] #delta",
        );
        assert_packed_arena_invariants(&vault);
        assert_eq!(vault.tag_notes("delta"), vec!["d.md"]);
        assert_eq!(vault.backlink_sources("c.md"), vec!["d.md"]);
    }

    #[test]
    fn dense_note_slot_tables_track_add_update_rename_and_swap_remove() {
        fn assert_dense(vault: &Vault) {
            assert_eq!(vault.timestamps.len(), vault.notes.len());
            assert_eq!(vault.observed_stamps.len(), vault.notes.len());
            assert_eq!(vault.note_revisions.len(), vault.notes.len());
            for slot in 0..vault.notes.len() {
                let path = vault
                    .arena
                    .get_string(vault.notes[slot].node_id())
                    .expect("path interned");
                let expected_ts = vault.get_timestamps(path).unwrap_or((None, None));
                assert_eq!(vault.timestamps[slot].as_pair(), expected_ts);
                assert_eq!(vault.observed_stamps[slot], vault.observed_stamp(path));
                assert_eq!(vault.note_revisions[slot], vault.note_revision(path).unwrap());
            }
        }

        let mut vault = Vault::new();
        vault.add_note("a.md", "---\ntitle: A\n---\n#alpha");
        vault.add_note("b.md", "---\ntitle: B\n---\n#beta");
        vault.add_note("c.md", "---\ntitle: C\n---\n#gamma");
        let stamp_a = FileStamp { mtime_ns: 111, size: 1 };
        let stamp_b = FileStamp { mtime_ns: 222, size: 2 };
        let stamp_c = FileStamp { mtime_ns: 333, size: 3 };
        vault.set_timestamps("a.md", Some(10), Some(100));
        vault.set_timestamps("b.md", Some(20), Some(200));
        vault.set_timestamps("c.md", Some(30), Some(300));
        vault.set_observed_stamp("a.md", Some(stamp_a));
        vault.set_observed_stamp("b.md", Some(stamp_b));
        vault.set_observed_stamp("c.md", Some(stamp_c));
        assert_dense(&vault);

        // Update in place keeps timestamps/observed stamps and bumps revision.
        let rev_b = vault.note_revision("b.md").expect("b revision");
        vault.add_note("b.md", "---\ntitle: B2\n---\n#beta #beta2");
        assert_eq!(vault.get_timestamps("b.md"), Some((Some(20), Some(200))));
        assert_eq!(vault.observed_stamp("b.md"), Some(stamp_b));
        assert_eq!(vault.note_revision("b.md"), Some(rev_b + 1));
        assert_dense(&vault);

        // Rename c.md -> renamed.md through the pending-replacement seam.
        let meta = vault.file_metadata("c.md").expect("c metadata");
        vault.replace_path("c.md", "renamed.md");
        vault.add_note_metadata("renamed.md", meta);
        vault.set_timestamps("renamed.md", Some(40), Some(400));
        vault.set_observed_stamp("renamed.md", Some(stamp_c));
        vault.remove_note("c.md");
        assert!(vault.metadata("c.md").is_none());
        assert_eq!(
            vault.get_timestamps("renamed.md"),
            Some((Some(40), Some(400)))
        );
        let rev_renamed = vault.note_revision("renamed.md").expect("renamed rev");
        assert_dense(&vault);

        // Non-note timestamp staging lives outside the dense tables until add.
        vault.set_timestamps("late.md", Some(99), Some(98));
        assert_eq!(vault.notes.len(), 3);
        vault.add_note("late.md", "late body");
        assert_eq!(vault.get_timestamps("late.md"), Some((Some(99), Some(98))));
        assert_dense(&vault);

        // Removing a middle note swap-removes the tail in lockstep.
        let rev_a = vault.note_revision("a.md").expect("a rev");
        let idx_b = vault
            .note_paths()
            .iter()
            .position(|p| p == "b.md")
            .expect("b present");
        assert_eq!(idx_b, 1);
        vault.remove_note("b.md");
        assert_eq!(vault.notes.len(), 3);
        assert_eq!(vault.get_timestamps("a.md"), Some((Some(10), Some(100))));
        assert_eq!(vault.get_timestamps("late.md"), Some((Some(99), Some(98))));
        assert_eq!(vault.get_timestamps("renamed.md"), Some((Some(40), Some(400))));
        assert_eq!(vault.observed_stamp("renamed.md"), Some(stamp_c));
        assert_eq!(vault.note_revision("a.md"), Some(rev_a));
        assert_eq!(vault.note_revision("renamed.md"), Some(rev_renamed));
        assert_eq!(vault.observed_stamp("a.md"), Some(stamp_a));
        assert_dense(&vault);
    }

}
