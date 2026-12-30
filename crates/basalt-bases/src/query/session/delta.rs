use std::collections::{HashMap, HashSet};

use basalt_tables::{build_page_row_full, PageRow};
use basalt_vault::Vault;

use crate::columns::ColumnKind;
use crate::config::BaseSource;

use super::super::pushdown::{has_pushdown_filter, path_matches_pushdown};
use super::super::search::search_tokens;
use super::super::source::{asset_revision_key, scan_note_metadata_props, scan_vault_catalog};
use super::super::task_rows::{collect_task_rows_for_path, insert_task_aggregates};
use super::super::BaseError;
use super::{evaluate_candidate, BaseQuerySession, SessionCandidate};

impl BaseQuerySession {
    /// Apply an incremental 1-file delta without scanning the rest of the vault.
    pub fn apply_file_delta(&mut self, vault: &Vault, path: &str) -> Result<(), BaseError> {
        self.last_rebuilt_count = 0;
        self.today = basalt_tables::current_today();
        let search_active = search_tokens(self.search.as_deref()).is_some();
        let is_pushed_down = has_pushdown_filter(self.stage1.filter.as_ref());
        let path_is_candidate =
            !is_pushed_down || path_matches_pushdown(vault, self.stage1.filter.as_ref(), path);
        if self.stage1.effective_source == BaseSource::Tasks {
            self.apply_task_file_delta(vault, path, is_pushed_down, path_is_candidate);
            self.vault_revision = vault.graph_revision();
            self.stage3_dirty = true;
            return Ok(());
        }
        if !path_is_candidate {
            // A pushed-down filter excludes this path; drop any stale candidate
            // and keep vault-wide catalog discovery fresh for its properties.
            if let Some(meta) = vault.metadata(path) {
                scan_note_metadata_props(
                    meta,
                    vault.frontmatter_pool(),
                    self.stage1.effective_source,
                    &mut self.vault_props,
                    &mut self.vault_prop_idx,
                    &mut self.inline_keys,
                );
            }
            if let Some(idx) = self.row_index.remove(path) {
                let removed = self.candidates.swap_remove(idx);
                if !removed.row.frontmatter.is_empty() {
                    self.props_maybe_stale = true;
                }
                if idx < self.candidates.len() {
                    let moved_row_id = self.candidates[idx].row_id.clone();
                    self.row_index.insert(moved_row_id, idx);
                }
                self.last_rebuilt_count = 1;
            }
        } else if let Some(meta) = vault.metadata(path) {
            let fp = vault.note_revision(path).unwrap_or(0);
            let mut row = build_page_row_full(vault, path, Some(meta))
                .map_err(|e| BaseError::ViewNotFound(format!("row error for {path}: {e}")))?;
            insert_task_aggregates(&mut row, meta.tasks());
            if self.stage1.needs_backlinks {
                row.backlinks = vault.backlink_sources(path);
            }
            let candidate = evaluate_candidate(
                &self.stage1,
                &self.this,
                row,
                fp,
                meta.leaf_kind(),
                path.to_string(),
                self.today,
                search_active,
            );
            self.record_props(&candidate.row);
            self.upsert_candidate(candidate);
            self.last_rebuilt_count = 1;
        } else if let Some(asset) = vault.asset_index.get(path) {
            let fp = asset_revision_key(vault, asset);
            let mut row = build_page_row_full(vault, path, None)
                .map_err(|e| BaseError::ViewNotFound(format!("row error for {path}: {e}")))?;
            if self.stage1.needs_backlinks {
                row.backlinks = vault.backlink_sources(path);
            }
            let leaf_kind = basalt_vault::classify_document(std::path::Path::new(path), None);
            let candidate = evaluate_candidate(
                &self.stage1,
                &self.this,
                row,
                fp,
                leaf_kind,
                path.to_string(),
                self.today,
                search_active,
            );
            self.record_props(&candidate.row);
            self.upsert_candidate(candidate);
            self.last_rebuilt_count = 1;
        } else if let Some(idx) = self.row_index.remove(path) {
            let removed = self.candidates.swap_remove(idx);
            if !removed.row.frontmatter.is_empty() {
                self.props_maybe_stale = true;
            }
            if idx < self.candidates.len() {
                let moved_row_id = self.candidates[idx].row_id.clone();
                self.row_index.insert(moved_row_id, idx);
            }
            self.last_rebuilt_count = 1;
        }
        if self.props_maybe_stale && is_pushed_down {
            self.refresh_vault_catalog(vault);
        }
        self.vault_revision = vault.graph_revision();
        self.stage3_dirty = true;
        Ok(())
    }

    /// Tasks-source 1-file delta: rebuild only `path`'s task rows in the
    /// session (ADR-0140 §51) through the tables per-path collector, so no
    /// other note is decoded. Stale rows for `path` are removed.
    fn apply_task_file_delta(
        &mut self,
        vault: &Vault,
        path: &str,
        is_pushed_down: bool,
        path_is_candidate: bool,
    ) {
        let backlinks = if self.stage1.needs_backlinks {
            let sources = vault.backlink_sources(path);
            let mut map = HashMap::new();
            if !sources.is_empty() {
                map.insert(path.to_string(), sources);
            }
            Some(map)
        } else {
            None
        };
        if !path_is_candidate {
            if let Some(meta) = vault.metadata(path) {
                scan_note_metadata_props(
                    meta,
                    vault.frontmatter_pool(),
                    self.stage1.effective_source,
                    &mut self.vault_props,
                    &mut self.vault_prop_idx,
                    &mut self.inline_keys,
                );
            }
            let stale: Vec<String> = self
                .candidates
                .iter()
                .filter(|c| c.row.path == path)
                .map(|c| c.row_id.clone())
                .collect();
            let rebuilt = self.remove_candidate_row_ids(&stale);
            if self.props_maybe_stale {
                self.refresh_vault_catalog(vault);
            }
            self.errors.retain(|existing| existing.path != path);
            self.last_rebuilt_count = rebuilt;
            return;
        }
        let (collected, errors) = collect_task_rows_for_path(vault, path, backlinks.as_ref());
        self.errors.retain(|existing| existing.path != path);
        self.errors.extend(errors);
        let search_active = search_tokens(self.search.as_deref()).is_some();

        let mut new_ids: HashSet<String> = HashSet::new();
        let mut rebuilt = 0usize;
        for c in collected {
            new_ids.insert(c.row_id.clone());
            let cand = evaluate_candidate(
                &self.stage1,
                &self.this,
                c.row,
                c.revision,
                c.leaf_kind,
                c.row_id,
                self.today,
                search_active,
            );
            self.record_props(&cand.row);
            self.upsert_candidate(cand);
            rebuilt += 1;
        }
        let stale: Vec<String> = self
            .candidates
            .iter()
            .filter(|c| c.row.path == path && !new_ids.contains(&c.row_id))
            .map(|c| c.row_id.clone())
            .collect();
        rebuilt += self.remove_candidate_row_ids(&stale);
        if self.props_maybe_stale && is_pushed_down {
            self.refresh_vault_catalog(vault);
        }
        self.last_rebuilt_count = rebuilt;
    }

    /// Re-evaluate one cached candidate from its existing row (no decode).
    pub(super) fn reevaluate_candidate_at(&mut self, idx: usize) {
        let row = std::mem::take(&mut self.candidates[idx].row);
        let row_id = std::mem::take(&mut self.candidates[idx].row_id);
        let revision = self.candidates[idx].revision;
        let leaf_kind = self.candidates[idx].leaf_kind;
        let today = self.today;
        let search_active = search_tokens(self.search.as_deref()).is_some();
        self.candidates[idx] = evaluate_candidate(
            &self.stage1,
            &self.this,
            row,
            revision,
            leaf_kind,
            row_id,
            today,
            search_active,
        );
    }

    /// Replace a candidate's backlinks and re-evaluate it in place when
    /// the fresh set differs. Returns whether anything changed.
    pub(super) fn refresh_candidate_backlinks(&mut self, idx: usize, fresh: &[String]) -> bool {
        if self.candidates[idx].row.backlinks.as_slice() == fresh {
            return false;
        }
        self.candidates[idx].row.backlinks = fresh.to_vec();
        self.reevaluate_candidate_at(idx);
        true
    }

    pub(super) fn remove_candidate_row_ids(&mut self, row_ids: &[String]) -> usize {
        let mut removed = 0;
        for row_id in row_ids {
            if let Some(idx) = self.row_index.remove(row_id) {
                let stale = self.candidates.swap_remove(idx);
                if !stale.row.frontmatter.is_empty() {
                    self.props_maybe_stale = true;
                }
                if idx < self.candidates.len() {
                    let moved = self.candidates[idx].row_id.clone();
                    self.row_index.insert(moved, idx);
                }
                removed += 1;
            }
        }
        removed
    }

    pub(super) fn upsert_candidate(&mut self, cand: SessionCandidate) {
        let row_id = cand.row_id.clone();
        if let Some(&idx) = self.row_index.get(&row_id) {
            let old = &self.candidates[idx].row;
            if old.frontmatter.iter().any(|property| {
                !cand
                    .row
                    .frontmatter
                    .iter()
                    .any(|next| next.key.eq_ignore_ascii_case(&property.key))
            }) {
                self.props_maybe_stale = true;
            }
            self.candidates[idx] = cand;
        } else {
            let idx = self.candidates.len();
            self.row_index.insert(row_id, idx);
            self.candidates.push(cand);
        }
    }

    pub(super) fn record_props(&mut self, row: &PageRow) {
        for key in &row.inline_field_keys {
            self.inline_keys.insert(key.clone());
        }
        for property in &row.frontmatter {
            let kind = ColumnKind::of(&property.value);
            let lower_storage;
            let lower = if property.key.bytes().any(|byte| byte.is_ascii_uppercase()) {
                lower_storage = property.key.to_ascii_lowercase();
                lower_storage.as_str()
            } else {
                property.key.as_str()
            };
            if let Some(&idx) = self.vault_prop_idx.get(lower) {
                if self.vault_props[idx].1 == ColumnKind::Other && kind != ColumnKind::Other {
                    self.vault_props[idx].1 = kind;
                }
            } else {
                let idx = self.vault_props.len();
                self.vault_prop_idx.insert(lower.to_string(), idx);
                self.vault_props.push((property.key.clone(), kind));
            }
        }
    }

    pub(super) fn refresh_vault_catalog(&mut self, vault: &Vault) {
        let (props, inline_keys) = scan_vault_catalog(vault, self.stage1.effective_source);
        self.vault_prop_idx.clear();
        for (index, (id, _)) in props.iter().enumerate() {
            self.vault_prop_idx.insert(id.to_ascii_lowercase(), index);
        }
        self.vault_props = props;
        self.inline_keys = inline_keys;
        self.props_maybe_stale = false;
    }
}
