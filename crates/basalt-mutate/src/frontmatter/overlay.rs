//! Logical frontmatter overlay: entries, virtual block creation, and patches.

use std::ops::Range;

use basalt_parser::{canonical_inline_key, parse_frontmatter};
use basalt_types::{frontmatter_bounds, FrontmatterDiagnosticKind, TypedValue};

use crate::frontmatter::format::{detect_list_indent, format_entry, utf16_to_byte};
use crate::types::MutatorError;
use crate::types::PropertyMutationOp;

struct ExistingEntry {
    key: String,
    key_start: usize,
    value_end: usize,
    delete_end: usize,
    list_indent: String,
    original_value: TypedValue,
    state: EntryState,
}

enum EntryState {
    Unchanged,
    Updated {
        value: TypedValue,
        formatted: String,
    },
    Deleted,
}

struct SyntheticEntry {
    key: String,
    value: TypedValue,
    formatted: String,
}

#[derive(Clone, Copy)]
enum Selected {
    Existing(usize),
    Synthetic(usize),
}

impl Selected {
    fn key<'a>(self, existing: &'a [ExistingEntry], synthetic: &'a [SyntheticEntry]) -> &'a str {
        match self {
            Self::Existing(index) => &existing[index].key,
            Self::Synthetic(index) => &synthetic[index].key,
        }
    }

    fn value<'a>(
        self,
        existing: &'a [ExistingEntry],
        synthetic: &'a [SyntheticEntry],
    ) -> &'a TypedValue {
        match self {
            Self::Existing(index) => existing[index].state.value(&existing[index].original_value),
            Self::Synthetic(index) => &synthetic[index].value,
        }
    }
}

impl EntryState {
    fn value<'a>(&'a self, original: &'a TypedValue) -> &'a TypedValue {
        match self {
            Self::Updated { value, .. } => value,
            Self::Unchanged | Self::Deleted => original,
        }
    }
}

pub(crate) struct FrontmatterOutcome {
    pub key: String,
    pub changed: bool,
    pub previous_value: Option<TypedValue>,
    pub new_value: Option<TypedValue>,
    pub read_only_body_tags: Vec<String>,
}

pub(crate) struct FrontmatterOverlay {
    bounds: Option<basalt_types::FrontmatterBounds>,
    bom_len: usize,
    nl: &'static str,
    invalid_yaml: Option<String>,
    existing: Vec<ExistingEntry>,
    synthetic: Vec<SyntheticEntry>,
    rest_nonempty: bool,
}

impl FrontmatterOverlay {
    pub(crate) fn scan(source: &str) -> Self {
        let bounds = frontmatter_bounds(source);
        let bom_len = if source.starts_with('\u{feff}') { 3 } else { 0 };
        let nl = crate::frontmatter::format::detect_newline(source);
        let model = parse_frontmatter(source);
        let invalid_yaml = model
            .diagnostics
            .iter()
            .find(|diag| diag.kind == FrontmatterDiagnosticKind::InvalidYaml)
            .map(|diag| diag.message.clone());
        let mut existing = Vec::with_capacity(model.entries.len());
        if let Some(bounds) = bounds {
            let bytes = source.as_bytes();
            for entry in model.entries {
                let key_start = utf16_to_byte(source, entry.key_span.start);
                let value_end = utf16_to_byte(source, entry.value_span.end);
                let mut delete_end = value_end;
                if delete_end < bounds.close_start && bytes.get(delete_end) == Some(&b'\r') {
                    delete_end += 1;
                }
                if delete_end < bounds.close_start && bytes.get(delete_end) == Some(&b'\n') {
                    delete_end += 1;
                }
                let list_indent = detect_list_indent(&source[key_start..value_end]);
                existing.push(ExistingEntry {
                    key: entry.key,
                    key_start,
                    value_end,
                    delete_end,
                    list_indent,
                    original_value: entry.value,
                    state: EntryState::Unchanged,
                });
            }
        }
        let rest_nonempty = source.len() > bom_len;
        Self {
            bounds,
            bom_len,
            nl,
            invalid_yaml,
            existing,
            synthetic: Vec::new(),
            rest_nonempty,
        }
    }

    fn live_keys(&self) -> impl Iterator<Item = &str> {
        let existing = self
            .existing
            .iter()
            .filter(|entry| !matches!(entry.state, EntryState::Deleted))
            .map(|entry| entry.key.as_str());
        let synthetic = self.synthetic.iter().map(|entry| entry.key.as_str());
        existing.chain(synthetic)
    }

    pub(crate) fn contains_projected_key(&self, key: &str) -> bool {
        self.live_keys()
            .any(|existing| frontmatter_key_matches(existing, key))
    }

    pub(crate) fn mutate<F>(
        &mut self,
        property: &str,
        op: &PropertyMutationOp,
        body_tags: F,
    ) -> Result<FrontmatterOutcome, MutatorError>
    where
        F: FnOnce() -> Vec<String>,
    {
        let key = crate::types::resolve_mutable_property_key(property)?;
        if let Some(message) = &self.invalid_yaml {
            return Err(MutatorError::InvalidFrontmatter(message.clone()));
        }

        let read_only_body_tags = if key == "tags" {
            body_tags()
        } else {
            Vec::new()
        };

        let selected = self.select_entry(&key);
        let (stored_key, previous_value) = match selected {
            Some(selected) => (
                selected.key(&self.existing, &self.synthetic).to_string(),
                Some(selected.value(&self.existing, &self.synthetic).clone())
                    .filter(|v| !matches!(v, TypedValue::Null)),
            ),
            None => (key.clone(), None),
        };
        let target_value = compute_target_value(&key, previous_value.as_ref(), op)?;
        if target_value == previous_value {
            return Ok(FrontmatterOutcome {
                key,
                changed: false,
                previous_value,
                new_value: target_value,
                read_only_body_tags,
            });
        }

        let indent = match selected {
            Some(Selected::Existing(index)) => self.existing[index].list_indent.as_str(),
            _ => "  ",
        };
        let formatted = match &target_value {
            Some(value) => Some(format_entry(&stored_key, value, indent, self.nl)?),
            None => None,
        };
        self.commit_change(selected, key.clone(), target_value.clone(), formatted);
        Ok(FrontmatterOutcome {
            key,
            changed: true,
            previous_value,
            new_value: target_value,
            read_only_body_tags,
        })
    }

    fn select_entry(&self, key: &str) -> Option<Selected> {
        let mut entries: Vec<(Selected, &str)> = Vec::new();
        for (index, entry) in self.existing.iter().enumerate() {
            if !matches!(entry.state, EntryState::Deleted) {
                entries.push((Selected::Existing(index), entry.key.as_str()));
            }
        }
        for (index, entry) in self.synthetic.iter().enumerate() {
            entries.push((Selected::Synthetic(index), entry.key.as_str()));
        }
        entries
            .iter()
            .find(|(_, existing)| *existing == key)
            .map(|(selected, _)| *selected)
            .or_else(|| {
                entries
                    .iter()
                    .find(|(_, existing)| frontmatter_key_matches(existing, key))
                    .map(|(selected, _)| *selected)
            })
    }

    fn commit_change(
        &mut self,
        selected: Option<Selected>,
        key: String,
        target_value: Option<TypedValue>,
        formatted: Option<String>,
    ) {
        match selected {
            Some(Selected::Existing(index)) => match (target_value, formatted) {
                (Some(value), Some(formatted)) => {
                    self.existing[index].state = EntryState::Updated { value, formatted };
                }
                _ => self.existing[index].state = EntryState::Deleted,
            },
            Some(Selected::Synthetic(index)) => match (target_value, formatted) {
                (Some(value), Some(formatted)) => {
                    self.synthetic[index].value = value;
                    self.synthetic[index].formatted = formatted;
                }
                _ => {
                    self.synthetic.remove(index);
                }
            },
            None => {
                if let (Some(value), Some(formatted)) = (target_value, formatted) {
                    self.synthetic.push(SyntheticEntry {
                        key,
                        value,
                        formatted,
                    });
                }
            }
        }
    }

    pub(crate) fn patches(&self, body_nonempty: bool) -> Vec<(Range<usize>, String)> {
        let mut patches = Vec::new();
        for entry in &self.existing {
            match &entry.state {
                EntryState::Unchanged => {}
                EntryState::Updated { formatted, .. } => {
                    patches.push((entry.key_start..entry.value_end, formatted.clone()));
                }
                EntryState::Deleted => {
                    patches.push((entry.key_start..entry.delete_end, String::new()));
                }
            }
        }
        match self.bounds {
            Some(bounds) => {
                if !self.synthetic.is_empty() {
                    let mut inserted = String::new();
                    for entry in &self.synthetic {
                        inserted.push_str(&entry.formatted);
                        inserted.push_str(self.nl);
                    }
                    patches.push((bounds.close_start..bounds.close_start, inserted));
                }
            }
            None => {
                if !self.synthetic.is_empty() {
                    let mut inserted = format!("---{}", self.nl);
                    for entry in &self.synthetic {
                        inserted.push_str(&entry.formatted);
                        inserted.push_str(self.nl);
                    }
                    inserted.push_str("---");
                    if self.rest_nonempty || body_nonempty {
                        inserted.push_str(self.nl);
                    }
                    patches.push((self.bom_len..self.bom_len, inserted));
                }
            }
        }
        patches
    }
}

fn frontmatter_key_matches(existing_key: &str, key: &str) -> bool {
    existing_key == key || canonical_inline_key(existing_key) == key
}

fn is_empty_value(value: &TypedValue) -> bool {
    match value {
        TypedValue::Null => true,
        TypedValue::Text { value } => value.is_empty(),
        TypedValue::List { items } => items.is_empty(),
        _ => false,
    }
}

fn normalize_item(key: &str, value: TypedValue) -> Result<TypedValue, MutatorError> {
    match value {
        TypedValue::Number { value: n } if !n.is_finite() => {
            Err(MutatorError::InvalidValue("non-finite number".to_string()))
        }
        TypedValue::Text { value: s } if key == "tags" => {
            let clean = s.strip_prefix('#').unwrap_or(&s).to_string();
            Ok(TypedValue::Text { value: clean.into() })
        }
        TypedValue::List { items } => {
            let mut out = Vec::with_capacity(items.len());
            for item in items {
                let norm = normalize_item(key, item)?;
                if !is_empty_value(&norm) {
                    out.push(norm);
                }
            }
            Ok(TypedValue::List { items: out })
        }
        TypedValue::Duration { .. } | TypedValue::Object { .. } => Err(MutatorError::InvalidValue(
            "unsupported property value type".to_string(),
        )),
        other => Ok(other),
    }
}

fn compute_target_value(
    key: &str,
    previous: Option<&TypedValue>,
    op: &PropertyMutationOp,
) -> Result<Option<TypedValue>, MutatorError> {
    match op {
        PropertyMutationOp::Clear => Ok(None),
        PropertyMutationOp::Set { value } => {
            let normalized = normalize_item(key, value.clone())?;
            if is_empty_value(&normalized) {
                Ok(None)
            } else {
                Ok(Some(normalized))
            }
        }
        PropertyMutationOp::ListAdd { item } => {
            let normalized = normalize_item(key, item.clone())?;
            if is_empty_value(&normalized) {
                return Ok(previous.cloned());
            }
            let mut items = match previous {
                Some(TypedValue::List { items }) => items.clone(),
                Some(other) => vec![other.clone()],
                None => Vec::new(),
            };
            if !items.contains(&normalized) {
                items.push(normalized);
            }
            Ok(Some(TypedValue::List { items }))
        }
        PropertyMutationOp::ListRemove { item } => {
            let normalized = normalize_item(key, item.clone())?;
            match previous {
                None => Ok(None),
                Some(TypedValue::List { items }) => {
                    let filtered: Vec<TypedValue> = items
                        .iter()
                        .filter(|x| *x != &normalized)
                        .cloned()
                        .collect();
                    if filtered.is_empty() {
                        Ok(None)
                    } else {
                        Ok(Some(TypedValue::List { items: filtered }))
                    }
                }
                Some(other) => {
                    if other == &normalized {
                        Ok(None)
                    } else {
                        Ok(Some(other.clone()))
                    }
                }
            }
        }
    }
}
