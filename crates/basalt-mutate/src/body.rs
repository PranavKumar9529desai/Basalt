//! Logical line overlay: per-line inline-field spans, task-line state, and
//! single-pass patch emission for body/task edits.

mod inline_edit;

pub(crate) use inline_edit::InlineEditOutcome;

use std::collections::{HashMap, HashSet};
use std::ops::Range;

use basalt_parser::{canonical_inline_key, locate_inline_fields, InlineFieldMatch};
use basalt_types::frontmatter_bounds;

use crate::types::MutatorError;
use crate::types::PropertyMutationOp;

pub(crate) struct LineNode {
    pub(crate) synthetic: bool,
    pub(crate) orig_start: usize,
    pub(crate) orig_end: usize,
    pub(crate) orig_content_end: usize,
    pub(crate) content: Option<String>,
    pub(crate) ending: Option<String>,
    pub(crate) deleted: bool,
    pub(crate) fields: Option<Vec<InlineFieldMatch>>,
}

pub(crate) struct BodyOverlay<'a> {
    pub(crate) source: &'a str,
    pub(crate) nl: &'static str,
    pub(crate) nodes: Vec<LineNode>,
    pub(crate) order: Vec<usize>,
    pub(crate) positions: Vec<usize>,
    pub(crate) line_no_to_id: HashMap<u32, usize>,
    pub(crate) original_line_count: u32,
    pub(crate) original_task_desc: HashMap<u32, String>,
    pub(crate) raw_index: HashMap<String, HashSet<usize>>,
    pub(crate) canon_index: HashMap<String, HashSet<usize>>,
}

impl<'a> BodyOverlay<'a> {
    pub(crate) fn new(source: &'a str) -> Self {
        let nl = crate::frontmatter::detect_newline(source);
        let mut overlay = Self {
            source,
            nl,
            nodes: Vec::new(),
            order: Vec::new(),
            positions: Vec::new(),
            line_no_to_id: HashMap::new(),
            original_line_count: 0,
            original_task_desc: HashMap::new(),
            raw_index: HashMap::new(),
            canon_index: HashMap::new(),
        };
        let bytes = source.as_bytes();
        let bom_len = if source.starts_with('\u{feff}') { 3 } else { 0 };
        let mut start = bom_len;
        let mut line_no = 1u32;
        while start < source.len() {
            let line_end = source[start..]
                .find('\n')
                .map_or(source.len(), |rel| start + rel + 1);
            let mut content_end = line_end;
            if content_end > start && bytes[content_end - 1] == b'\n' {
                content_end -= 1;
                if content_end > start && bytes[content_end - 1] == b'\r' {
                    content_end -= 1;
                }
            }
            if let Some(parsed) = basalt_task::parse_task_line(&source[start..content_end]) {
                overlay
                    .original_task_desc
                    .insert(line_no, parsed.description);
            }
            let id = overlay.nodes.len();
            overlay.nodes.push(LineNode {
                synthetic: false,
                orig_start: start,
                orig_end: line_end,
                orig_content_end: content_end,
                content: None,
                ending: None,
                deleted: false,
                fields: None,
            });
            overlay.positions.push(overlay.order.len());
            overlay.order.push(id);
            overlay.line_no_to_id.insert(line_no, id);
            line_no += 1;
            start = line_end;
        }
        overlay.original_line_count = line_no - 1;
        overlay.scan_body_fields();
        overlay
    }

    fn scan_body_fields(&mut self) {
        let bom_len = if self.source.starts_with('\u{feff}') {
            3
        } else {
            0
        };
        let body_start = frontmatter_bounds(self.source)
            .map_or(bom_len, |bounds| bounds.body_start)
            .max(bom_len);
        if body_start > self.source.len() {
            return;
        }
        let located = locate_inline_fields(&self.source[body_start..]);
        if located.is_empty() {
            return;
        }
        let start_to_id: HashMap<usize, usize> = self
            .line_no_to_id
            .values()
            .map(|&id| (self.nodes[id].orig_start, id))
            .collect();
        let mut by_line: HashMap<usize, Vec<InlineFieldMatch>> = HashMap::new();
        for mut field in located {
            let abs_line_start = body_start + field.line_range.start;
            let Some(&line_id) = start_to_id.get(&abs_line_start) else {
                continue;
            };
            let line_start = self.nodes[line_id].orig_start;
            let content_len = self.nodes[line_id].orig_content_end - line_start;
            field.line_range = 0..content_len;
            field.value_range = (body_start + field.value_range.start - line_start)
                ..(body_start + field.value_range.end - line_start);
            field.token_range = (body_start + field.token_range.start - line_start)
                ..(body_start + field.token_range.end - line_start);
            by_line.entry(line_id).or_default().push(field);
        }
        for (line_id, fields) in by_line {
            for field in &fields {
                self.raw_index
                    .entry(field.raw_key.clone())
                    .or_default()
                    .insert(line_id);
                self.canon_index
                    .entry(field.canonical_key.clone())
                    .or_default()
                    .insert(line_id);
            }
            self.nodes[line_id].fields = Some(fields);
        }
    }

    pub(crate) fn content_of(&self, id: usize) -> &str {
        let node = &self.nodes[id];
        match &node.content {
            Some(text) => text,
            None => &self.source[node.orig_start..node.orig_content_end],
        }
    }

    pub(crate) fn ending_of(&self, id: usize) -> &str {
        let node = &self.nodes[id];
        match &node.ending {
            Some(text) => text,
            None => &self.source[node.orig_content_end..node.orig_end],
        }
    }

    fn remove_fields_from_index(&mut self, id: usize, fields: &[InlineFieldMatch]) {
        for field in fields {
            if let Some(set) = self.raw_index.get_mut(&field.raw_key) {
                set.remove(&id);
                if set.is_empty() {
                    self.raw_index.remove(&field.raw_key);
                }
            }
            if let Some(set) = self.canon_index.get_mut(&field.canonical_key) {
                set.remove(&id);
                if set.is_empty() {
                    self.canon_index.remove(&field.canonical_key);
                }
            }
        }
    }

    pub(crate) fn refresh_fields(&mut self, id: usize) {
        if let Some(old) = self.nodes[id].fields.take() {
            self.remove_fields_from_index(id, &old);
        }
        let text = self.content_of(id).to_string();
        let fields = locate_inline_fields(&text);
        for field in &fields {
            self.raw_index
                .entry(field.raw_key.clone())
                .or_default()
                .insert(id);
            self.canon_index
                .entry(field.canonical_key.clone())
                .or_default()
                .insert(id);
        }
        self.nodes[id].fields = Some(fields);
    }

    pub(crate) fn set_content(&mut self, id: usize, updated: String) {
        let original_matches = if self.nodes[id].synthetic {
            false
        } else {
            let node = &self.nodes[id];
            self.source[node.orig_start..node.orig_content_end] == updated
        };
        self.nodes[id].content = if original_matches {
            None
        } else {
            Some(updated)
        };
        self.refresh_fields(id);
    }

    pub(crate) fn set_ending(&mut self, id: usize, updated: String) {
        let original_matches = if self.nodes[id].synthetic {
            false
        } else {
            let node = &self.nodes[id];
            self.source[node.orig_content_end..node.orig_end] == updated
        };
        self.nodes[id].ending = if original_matches {
            None
        } else {
            Some(updated)
        };
    }

    pub(crate) fn mark_line_deleted(&mut self, id: usize) {
        self.nodes[id].deleted = true;
        if let Some(old) = self.nodes[id].fields.take() {
            self.remove_fields_from_index(id, &old);
        }
    }

    pub(crate) fn original_line_id(&self, line_no: u32) -> Option<usize> {
        self.line_no_to_id.get(&line_no).copied()
    }

    pub(crate) fn original_task_description(&self, line_no: u32) -> Option<&str> {
        self.original_task_desc.get(&line_no).map(String::as_str)
    }

    pub(crate) fn original_line_exists(&self, line_no: u32) -> bool {
        line_no >= 1 && line_no <= self.original_line_count
    }

    /// Gather file-surface inline fields matching `key` in document order.
    pub(crate) fn file_occurrences(&self, key: &str) -> Vec<(usize, InlineFieldMatch)> {
        let canonical = canonical_inline_key(key);
        let mut selected: Vec<(usize, InlineFieldMatch)> = Vec::new();
        if key == canonical {
            self.collect_from_index(
                &self.canon_index,
                &canonical,
                |field| field.canonical_key == canonical,
                &mut selected,
            );
        } else {
            self.collect_from_index(
                &self.raw_index,
                key,
                |field| field.raw_key == key,
                &mut selected,
            );
            if selected.is_empty() {
                self.collect_from_index(
                    &self.canon_index,
                    &canonical,
                    |field| field.canonical_key == canonical,
                    &mut selected,
                );
            }
        }
        selected
    }

    fn collect_from_index(
        &self,
        index: &HashMap<String, HashSet<usize>>,
        map_key: &str,
        predicate: impl Fn(&InlineFieldMatch) -> bool,
        out: &mut Vec<(usize, InlineFieldMatch)>,
    ) {
        let Some(ids) = index.get(map_key) else {
            return;
        };
        let mut ordered: Vec<usize> = ids.iter().copied().collect();
        ordered.sort_by_key(|id| self.positions[*id]);
        for id in ordered {
            let Some(fields) = &self.nodes[id].fields else {
                continue;
            };
            for field in fields {
                if predicate(field) {
                    out.push((id, field.clone()));
                }
            }
        }
    }

    pub(crate) fn insert_synthetic_after(&mut self, anchor: usize, content: String) -> usize {
        let anchor_ending = self.ending_of(anchor).to_string();
        let new_ending = if anchor_ending.is_empty() {
            self.set_ending(anchor, self.nl.to_string());
            String::new()
        } else if anchor_ending == "\r\n" {
            "\r\n".to_string()
        } else if anchor_ending == "\n" {
            "\n".to_string()
        } else {
            self.nl.to_string()
        };
        let id = self.nodes.len();
        self.nodes.push(LineNode {
            synthetic: true,
            orig_start: 0,
            orig_end: 0,
            orig_content_end: 0,
            content: Some(content),
            ending: Some(new_ending),
            deleted: false,
            fields: None,
        });
        self.positions.push(0);
        let insert_at = self.positions[anchor] + 1;
        self.order.insert(insert_at, id);
        for pos in insert_at..self.order.len() {
            let node_id = self.order[pos];
            self.positions[node_id] = pos;
        }
        self.refresh_fields(id);
        id
    }

    pub(crate) fn append_bare_field(
        &mut self,
        key: &str,
        token: &str,
    ) -> Result<usize, MutatorError> {
        crate::inline::validate_inline_key_for_write(key)?;
        let line = format!("{key}:: {token}");
        let last_live = self
            .order
            .iter()
            .rev()
            .copied()
            .find(|id| !self.nodes[*id].deleted);
        let id = self.nodes.len();
        let ending = if let Some(last) = last_live {
            let last_ending = self.ending_of(last).to_string();
            if last_ending.is_empty() {
                self.set_ending(last, self.nl.to_string());
                String::new()
            } else {
                self.nl.to_string()
            }
        } else {
            String::new()
        };
        self.nodes.push(LineNode {
            synthetic: true,
            orig_start: 0,
            orig_end: 0,
            orig_content_end: 0,
            content: Some(line),
            ending: Some(ending),
            deleted: false,
            fields: None,
        });
        self.positions.push(self.order.len());
        self.order.push(id);
        self.refresh_fields(id);
        Ok(id)
    }

    pub(crate) fn task_line_text(&self, line_no: u32) -> Option<String> {
        let id = self.original_line_id(line_no)?;
        if self.nodes[id].deleted {
            return Some(String::new());
        }
        Some(self.content_of(id).to_string())
    }

    pub(crate) fn set_task_line_content(&mut self, line_no: u32, updated: String) {
        if let Some(id) = self.original_line_id(line_no) {
            self.set_content(id, updated);
        }
    }

    pub(crate) fn mutate_inline_file(
        &mut self,
        key: &str,
        op: &PropertyMutationOp,
    ) -> Result<InlineEditOutcome, MutatorError> {
        inline_edit::mutate_inline_file(self, key, op)
    }

    pub(crate) fn mutate_inline_task(
        &mut self,
        line_no: u32,
        key: &str,
        op: &PropertyMutationOp,
    ) -> Result<InlineEditOutcome, MutatorError> {
        inline_edit::mutate_inline_task(self, line_no, key, op)
    }

    /// Emit patches against the original source for all original line edits,
    /// deletions, and synthetic line insertions.
    pub(crate) fn patches(&self) -> Vec<(Range<usize>, String)> {
        let mut patches: Vec<(Range<usize>, String)> = Vec::new();
        let mut pending = String::new();
        let mut anchor_pos: Option<usize> = None;
        let flush = |patches: &mut Vec<(Range<usize>, String)>,
                     pending: &mut String,
                     anchor: Option<usize>| {
            if !pending.is_empty() {
                let at = anchor.unwrap_or(0);
                patches.push((at..at, std::mem::take(pending)));
            }
        };
        let bom_len = if self.source.starts_with('\u{feff}') {
            3
        } else {
            0
        };
        for &id in &self.order {
            let node = &self.nodes[id];
            if node.synthetic {
                if !node.deleted {
                    pending.push_str(self.content_of(id));
                    pending.push_str(self.ending_of(id));
                    if anchor_pos.is_none() {
                        // Synthetics before any original line anchor after the
                        // BOM (or at 0 for an empty note).
                        anchor_pos = Some(bom_len);
                    }
                }
                continue;
            }
            flush(&mut patches, &mut pending, anchor_pos);
            anchor_pos = Some(node.orig_end);
            if node.deleted {
                patches.push((node.orig_start..node.orig_end, String::new()));
                continue;
            }
            let content = self.content_of(id);
            let ending = self.ending_of(id);
            let unchanged = node.content.is_none() && node.ending.is_none();
            if !unchanged {
                let mut replacement = String::with_capacity(content.len() + ending.len());
                replacement.push_str(content);
                replacement.push_str(ending);
                patches.push((node.orig_start..node.orig_end, replacement));
            }
        }
        flush(&mut patches, &mut pending, anchor_pos);
        patches
    }
}
