use std::collections::{HashMap, HashSet};

use basalt_tables::build_page_row_full;

use crate::config::BaseSource;
use basalt_vault::Vault;

use super::super::eval::this_row;
use super::super::pushdown::filter_pushdown_paths;
use super::super::search::search_tokens;
use super::super::source::{asset_revision_key, collect_vault_rows, hash_str, scan_vault_catalog};
use super::super::task_rows::{collect_task_rows_for_path, insert_task_aggregates};
use super::super::{BaseError, BaseRowError};
use super::{compile_stage1, evaluate_candidate, BaseQuerySession};

impl BaseQuerySession {
    /// Synchronize the session with the current `Vault` and query parameters,
    /// rebuilding only changed files or skipping Stage 1 when only `search` changed.
    pub fn sync_with_vault(
        &mut self,
        vault: &Vault,
        source: &str,
        view_name: Option<&str>,
        base_path: Option<&str>,
        search: Option<&str>,
    ) -> Result<(), BaseError> {
        self.last_rebuilt_count = 0;
        self.today = basalt_tables::current_today();
        let new_hash = hash_str(source);
        let config_changed = new_hash != self.source_hash
            || self.requested_view.as_deref() != view_name
            || self.base_path.as_deref() != base_path;
        let rev = vault.graph_revision();

        let mut source_changed = false;
        if config_changed {
            let prev_backlinks = self.stage1.needs_backlinks;
            let prev_source = self.stage1.effective_source;
            self.stage1 = compile_stage1(source, view_name)?;
            self.source_hash = new_hash;
            self.requested_view = view_name.map(str::to_string);
            self.base_path = base_path.map(str::to_string);
            self.this = this_row(vault, base_path);
            if !self.this.path.is_empty() {
                self.this.backlinks = vault.backlink_sources(&self.this.path);
            }
            source_changed = self.stage1.effective_source != prev_source;
            if !source_changed && !prev_backlinks && self.stage1.needs_backlinks {
                let backlinks = vault.all_backlinks();
                for candidate in &mut self.candidates {
                    if let Some(sources) = backlinks.get(&candidate.row.path) {
                        candidate.row.backlinks = sources.clone();
                    }
                }
            }
        }

        if source_changed {
            // Candidate shapes differ across Files and Tasks (one row per file
            // vs one row per task line), so delta-matching by note revision
            // would reuse stale rows from the previous source.
            self.rebuild_all_candidates(vault);
            self.vault_revision = rev;
        } else {
            // Always delta-sync by per-note revision (ADR-0140 §15): the global
            // graph revision does not move for task-text or frontmatter-only
            // edits, so gating on it missed those changes entirely. The scan
            // is revision compares only — unchanged notes are never decoded —
            // and a config change re-evaluates survivors in place inside the
            // same pass.
            self.sync_changed_candidates(vault, rev, config_changed);
        }

        if self.search.as_deref() != search {
            self.search = search.map(str::to_string);
            if search_tokens(search).is_none() {
                for candidate in &mut self.candidates {
                    candidate.search_values = Vec::new();
                }
            }
            self.stage3_dirty = true;
        }
        Ok(())
    }

    pub(super) fn rebuild_all_candidates(&mut self, vault: &Vault) {
        self.candidates.clear();
        self.row_index.clear();
        self.vault_props.clear();
        self.vault_prop_idx.clear();
        self.inline_keys.clear();
        self.errors.clear();
        if !self.this.path.is_empty() {
            self.this.backlinks = vault.backlink_sources(&self.this.path);
        }
        let (props, inline_keys) = scan_vault_catalog(vault, self.stage1.effective_source);
        for (index, (id, _)) in props.iter().enumerate() {
            self.vault_prop_idx.insert(id.to_ascii_lowercase(), index);
        }
        self.vault_props = props;
        self.inline_keys = inline_keys;
        self.props_maybe_stale = false;
        let backlinks = if self.stage1.needs_backlinks {
            Some(vault.all_backlinks())
        } else {
            None
        };
        let candidate_paths = filter_pushdown_paths(vault, self.stage1.filter.as_ref());
        let (collected, errors) = collect_vault_rows(
            vault,
            self.stage1.effective_source,
            backlinks.as_ref(),
            candidate_paths.as_ref(),
            None,
        );
        self.errors = errors;
        let today = self.today;
        let search_active = search_tokens(self.search.as_deref()).is_some();
        for c in collected {
            let cand = evaluate_candidate(
                &self.stage1,
                &self.this,
                c.row,
                c.revision,
                c.leaf_kind,
                c.row_id,
                today,
                search_active,
            );
            self.upsert_candidate(cand);
        }
        self.last_rebuilt_count = self.candidates.len();
        self.stage3_dirty = true;
    }

    /// Delta-sync against `vault` keyed on per-note revisions (ADR-0140
    /// §15): a candidate whose note revision is unchanged is never
    /// re-decoded. Link-only changes refresh just the candidates whose
    /// backlink set actually changed, in place, without re-decoding any
    /// row — the old rebuild-all-rows-on-links-changed branch is deleted.
    fn sync_changed_candidates(
        &mut self,
        vault: &Vault,
        new_rev: basalt_vault::VaultGraphRevision,
        reevaluate_existing: bool,
    ) {
        if self.stage1.effective_source == BaseSource::Tasks {
            self.sync_task_candidates(vault, new_rev, reevaluate_existing);
            return;
        }
        let today = self.today;
        let search_active = search_tokens(self.search.as_deref()).is_some();
        let candidate_paths = filter_pushdown_paths(vault, self.stage1.filter.as_ref());
        let links_changed = self.stage1.needs_backlinks
            && new_rev.link_revision != self.vault_revision.link_revision;
        let backlinks = if links_changed {
            Some(vault.all_backlinks())
        } else {
            None
        };
        if !self.this.path.is_empty() && new_rev.link_revision != self.vault_revision.link_revision
        {
            self.this.backlinks = vault.backlink_sources(&self.this.path);
        }

        let mut live_paths: HashSet<&str> = HashSet::with_capacity(self.candidates.len());
        let mut rebuilt = 0usize;

        for (_id, path, meta) in vault.notes() {
            if candidate_paths
                .as_ref()
                .is_some_and(|paths| !paths.contains(path))
            {
                continue;
            }
            live_paths.insert(path);
            let rev = vault.note_revision(path).unwrap_or(0);
            if let Some(&idx) = self.row_index.get(path) {
                if self.candidates[idx].revision == rev {
                    if reevaluate_existing {
                        if let Some(bl) = &backlinks {
                            self.candidates[idx].row.backlinks =
                                bl.get(path).cloned().unwrap_or_default();
                        }
                        self.reevaluate_candidate_at(idx);
                    } else if let Some(bl) = &backlinks {
                        let fresh = bl.get(path).cloned().unwrap_or_default();
                        if self.refresh_candidate_backlinks(idx, &fresh) {
                            rebuilt += 1;
                        }
                    }
                    continue;
                }
            }
            match build_page_row_full(vault, path, Some(meta)) {
                Ok(mut row) => {
                    insert_task_aggregates(&mut row, meta.tasks());
                    if let Some(bl) = &backlinks {
                        if let Some(sources) = bl.get(path) {
                            row.backlinks = sources.clone();
                        }
                    } else if self.stage1.needs_backlinks {
                        row.backlinks = vault.backlink_sources(path);
                    }
                    let cand = evaluate_candidate(
                        &self.stage1,
                        &self.this,
                        row,
                        rev,
                        meta.leaf_kind(),
                        path.to_string(),
                        today,
                        search_active,
                    );
                    self.record_props(&cand.row);
                    self.upsert_candidate(cand);
                    self.errors.retain(|existing| existing.path != path);
                    rebuilt += 1;
                }
                Err(error) => {
                    self.errors.retain(|existing| existing.path != path);
                    self.errors.push(BaseRowError {
                        path: path.to_string(),
                        message: error.to_string(),
                    });
                }
            }
        }

        for asset in vault.asset_index.iter() {
            if live_paths.contains(asset.path.as_str())
                || candidate_paths
                    .as_ref()
                    .is_some_and(|paths| !paths.contains(asset.path.as_str()))
            {
                continue;
            }
            live_paths.insert(asset.path.as_str());
            let rev = asset_revision_key(vault, asset);
            if let Some(&idx) = self.row_index.get(asset.path.as_str()) {
                if self.candidates[idx].revision == rev {
                    if reevaluate_existing {
                        if let Some(bl) = &backlinks {
                            self.candidates[idx].row.backlinks =
                                bl.get(asset.path.as_str()).cloned().unwrap_or_default();
                        }
                        self.reevaluate_candidate_at(idx);
                    } else if let Some(bl) = &backlinks {
                        let fresh = bl.get(asset.path.as_str()).cloned().unwrap_or_default();
                        if self.refresh_candidate_backlinks(idx, &fresh) {
                            rebuilt += 1;
                        }
                    }
                    continue;
                }
            }
            match build_page_row_full(vault, &asset.path, None) {
                Ok(mut row) => {
                    if let Some(bl) = &backlinks {
                        if let Some(sources) = bl.get(asset.path.as_str()) {
                            row.backlinks = sources.clone();
                        }
                    }
                    let leaf_kind =
                        basalt_vault::classify_document(std::path::Path::new(&asset.path), None);
                    let cand = evaluate_candidate(
                        &self.stage1,
                        &self.this,
                        row,
                        rev,
                        leaf_kind,
                        asset.path.to_string(),
                        today,
                        search_active,
                    );
                    self.record_props(&cand.row);
                    self.upsert_candidate(cand);
                    self.errors.retain(|existing| existing.path != asset.path);
                    rebuilt += 1;
                }
                Err(error) => {
                    self.errors.retain(|existing| existing.path != asset.path);
                    self.errors.push(BaseRowError {
                        path: asset.path.to_string(),
                        message: error.to_string(),
                    });
                }
            }
        }

        let removed: Vec<String> = self
            .row_index
            .keys()
            .filter(|p| !live_paths.contains(p.as_str()))
            .cloned()
            .collect();
        rebuilt += self.remove_candidate_row_ids(&removed);
        if self.props_maybe_stale && candidate_paths.is_some() {
            self.refresh_vault_catalog(vault);
        }

        self.vault_revision = new_rev;
        self.last_rebuilt_count = rebuilt;
        if rebuilt > 0 || reevaluate_existing {
            self.stage3_dirty = true;
        }
    }

    /// Tasks-source delta sync (ADR-0140 §51): only notes whose per-note
    /// revision moved (or that newly carry tasks) have their task rows
    /// rebuilt; unchanged notes keep their candidates, and link-only
    /// changes refresh backlinks in place. Row materialization goes
    /// through the tables per-path collector, so only dirty paths are
    /// decoded.
    fn sync_task_candidates(
        &mut self,
        vault: &Vault,
        new_rev: basalt_vault::VaultGraphRevision,
        reevaluate_existing: bool,
    ) {
        let today = self.today;
        let search_active = search_tokens(self.search.as_deref()).is_some();
        let candidate_paths = filter_pushdown_paths(vault, self.stage1.filter.as_ref());
        let links_changed = self.stage1.needs_backlinks
            && new_rev.link_revision != self.vault_revision.link_revision;
        let backlinks = if links_changed {
            Some(vault.all_backlinks())
        } else {
            None
        };
        if !self.this.path.is_empty() && new_rev.link_revision != self.vault_revision.link_revision
        {
            self.this.backlinks = vault.backlink_sources(&self.this.path);
        }

        let mut by_path: HashMap<&str, Vec<usize>> = HashMap::with_capacity(self.candidates.len());
        for (idx, candidate) in self.candidates.iter().enumerate() {
            by_path
                .entry(candidate.row.path.as_str())
                .or_default()
                .push(idx);
        }
        let mut live_paths: HashSet<&str> = HashSet::with_capacity(vault.note_count());
        let mut dirty_paths: HashSet<&str> = HashSet::new();
        let mut unchanged_indices: Vec<(usize, &str)> = Vec::new();
        for (_id, path, meta) in vault.notes() {
            if candidate_paths
                .as_ref()
                .is_some_and(|paths| !paths.contains(path))
            {
                continue;
            }
            live_paths.insert(path);
            let rev = vault.note_revision(path).unwrap_or(0);
            match by_path.get(path) {
                Some(indices)
                    if indices
                        .iter()
                        .all(|&idx| self.candidates[idx].revision == rev) =>
                {
                    for &idx in indices {
                        unchanged_indices.push((idx, path));
                    }
                }
                Some(_) => {
                    dirty_paths.insert(path);
                }
                None => {
                    if !meta.tasks().is_empty() {
                        dirty_paths.insert(path);
                    }
                }
            }
        }
        drop(by_path);

        let mut rebuilt = 0usize;
        for &(idx, path) in &unchanged_indices {
            if reevaluate_existing {
                if let Some(bl) = &backlinks {
                    self.candidates[idx].row.backlinks = bl.get(path).cloned().unwrap_or_default();
                }
                self.reevaluate_candidate_at(idx);
            } else if let Some(bl) = &backlinks {
                let fresh = bl.get(path).cloned().unwrap_or_default();
                if self.refresh_candidate_backlinks(idx, &fresh) {
                    rebuilt += 1;
                }
            }
        }

        if !dirty_paths.is_empty() {
            let mut collected = Vec::new();
            let mut errors = Vec::new();
            for &path in &dirty_paths {
                let (path_rows, path_errors) =
                    collect_task_rows_for_path(vault, path, backlinks.as_ref());
                collected.extend(path_rows);
                errors.extend(path_errors);
            }
            self.errors
                .retain(|existing| !dirty_paths.contains(existing.path.as_str()));
            self.errors.extend(errors);
            let new_ids: HashSet<String> = collected.iter().map(|c| c.row_id.clone()).collect();
            for c in collected {
                let cand = evaluate_candidate(
                    &self.stage1,
                    &self.this,
                    c.row,
                    c.revision,
                    c.leaf_kind,
                    c.row_id,
                    today,
                    search_active,
                );
                self.record_props(&cand.row);
                self.upsert_candidate(cand);
                rebuilt += 1;
            }
            let stale: Vec<String> = self
                .candidates
                .iter()
                .filter(|c| {
                    dirty_paths.contains(c.row.path.as_str()) && !new_ids.contains(&c.row_id)
                })
                .map(|c| c.row_id.clone())
                .collect();
            rebuilt += self.remove_candidate_row_ids(&stale);
        }

        let stale: Vec<String> = self
            .candidates
            .iter()
            .filter(|c| !live_paths.contains(c.row.path.as_str()))
            .map(|c| c.row_id.clone())
            .collect();
        rebuilt += self.remove_candidate_row_ids(&stale);
        if self.props_maybe_stale && candidate_paths.is_some() {
            self.refresh_vault_catalog(vault);
        }

        self.vault_revision = new_rev;
        self.last_rebuilt_count = rebuilt;
        if rebuilt > 0 || reevaluate_existing {
            self.stage3_dirty = true;
        }
    }
}
