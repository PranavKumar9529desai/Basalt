use std::cmp::Ordering;
use std::collections::{BTreeMap, HashMap};

use basalt_tables::PageRow;

use super::super::eval::{compare_values, select_view};
use super::super::result::{derive_columns, group_limited};
use super::super::search::{search_tokens, searchable_values};
use super::super::source::lookup_prop_index;
use super::{BaseError, BaseQuerySession};

impl BaseQuerySession {
    /// Drop discovered properties no current candidate carries anymore: a
    /// delta-rebuilt session must derive the same column set a fresh session
    /// would, so a cleared inline field cannot linger as a `Null` column.
    fn prune_discovered_props(&mut self) {
        let mut live = vec![false; self.vault_props.len()];
        for candidate in &self.candidates {
            for property in &candidate.row.frontmatter {
                if let Some(idx) = lookup_prop_index(&self.vault_prop_idx, &property.key) {
                    live[idx] = true;
                }
            }
        }
        let old_props = std::mem::take(&mut self.vault_props);
        let mut kept = Vec::new();
        let mut next_idx = HashMap::new();
        for (index, (id, kind)) in old_props.into_iter().enumerate() {
            if live.get(index).copied().unwrap_or(false) {
                let lower = id.to_ascii_lowercase();
                next_idx.insert(lower, kept.len());
                kept.push((id, kind));
            }
        }
        self.vault_props = kept;
        self.vault_prop_idx = next_idx;
    }

    pub(super) fn run_stage3(&mut self) -> Result<(), BaseError> {
        if self.props_maybe_stale {
            self.prune_discovered_props();
            self.props_maybe_stale = false;
        }
        let view = select_view(&self.stage1.config, self.requested_view.as_deref())?;
        let tokens = search_tokens(self.search.as_deref());
        if tokens.is_some() {
            let formula_names = &self.stage1.formula_names;
            for cand in &mut self.candidates {
                if cand.passes_filter && cand.search_values.is_empty() {
                    cand.search_values =
                        searchable_values(&cand.row, &cand.formula_scope, formula_names);
                }
            }
        }
        let mut matched_indices: Vec<usize> = self
            .candidates
            .iter()
            .enumerate()
            .filter(|(_, cand)| {
                if !cand.passes_filter {
                    return false;
                }
                if let Some(tokens) = &tokens {
                    tokens
                        .iter()
                        .all(|token| cand.search_values.iter().any(|v| v.contains(token)))
                } else {
                    true
                }
            })
            .map(|(idx, _)| idx)
            .collect();

        let sort_specs = &self.stage1.sort;
        let candidates = &self.candidates;
        matched_indices.sort_by(|&a, &b| {
            let left = &candidates[a];
            let right = &candidates[b];
            for (index, (_, _, asc)) in sort_specs.iter().enumerate() {
                let ord = compare_values(&left.sort_keys[index], &right.sort_keys[index], *asc);
                if ord != Ordering::Equal {
                    return ord;
                }
            }
            left.row_id.cmp(&right.row_id)
        });

        self.total_matched = matched_indices.len();
        let available = if view.limit > 0 {
            self.total_matched.min(view.limit)
        } else {
            self.total_matched
        };
        matched_indices.truncate(available);
        self.limited_indices = matched_indices;

        let (columns, properties) = derive_columns(
            &self.stage1.config,
            view,
            &self.stage1.formulas,
            &self.vault_props,
            &self.inline_keys,
        );

        let (groups, grouped_rel, summaries) =
            if view.group_by.is_some() || !view.summaries.is_empty() {
                let limited_refs: Vec<(&PageRow, &basalt_tables::Scope)> = self
                    .limited_indices
                    .iter()
                    .map(|&idx| {
                        let cand = &self.candidates[idx];
                        (&cand.row, &cand.formula_scope)
                    })
                    .collect();
                let (groups, grouped_rel) = if view.group_by.is_some() {
                    group_limited(view, &limited_refs, &self.this, self.today)?
                } else {
                    (
                        Vec::new(),
                        (0..self.limited_indices.len())
                            .map(|index| (String::new(), index))
                            .collect(),
                    )
                };
                let summaries = if view.summaries.is_empty() {
                    BTreeMap::new()
                } else {
                    crate::summaries::compute_summaries_rows(
                        &self.stage1.config,
                        &view.summaries,
                        &columns,
                        &limited_refs,
                        &self.this,
                        self.today,
                    )?
                };
                (groups, grouped_rel, summaries)
            } else {
                (
                    Vec::new(),
                    (0..self.limited_indices.len())
                        .map(|index| (String::new(), index))
                        .collect(),
                    BTreeMap::new(),
                )
            };
        self.groups = groups;
        self.grouped = grouped_rel
            .into_iter()
            .map(|(gid, rel_idx)| (gid, self.limited_indices[rel_idx]))
            .collect();
        self.summaries = summaries;
        self.columns = columns;
        self.properties = properties;
        self.stage3_dirty = false;
        Ok(())
    }
}
