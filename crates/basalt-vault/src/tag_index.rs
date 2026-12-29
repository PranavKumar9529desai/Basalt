//! Derived tag tree: canonical counts per key and the exact-tag → note map.
//!
//! Rebuilt from `FileMetadata` on every add/remove, never persisted: the note
//! metadata is the authority, so the index cannot drift from it. `direct`
//! counts notes carrying exactly that key; `recursive` adds every child.

use std::collections::BTreeSet;

use rustc_hash::FxHashMap;

use basalt_graph::NodeId;
use basalt_types::{CompactString, TagKey};

#[derive(Clone, Debug, Default)]
pub(crate) struct TagIndex {
    nodes: FxHashMap<CompactString, TagNode>,
}

#[derive(Clone, Debug, Default)]
struct TagNode {
    direct: u64,
    recursive: u64,
    notes: Vec<NodeId>,
}

impl TagIndex {
    #[inline]
    fn node_mut(&mut self, key: &str) -> &mut TagNode {
        self.nodes
            .entry(CompactString::from(key))
            .or_default()
    }

    #[inline]
    fn push_note(node: &mut TagNode, note: NodeId) {
        // Note ids are assigned monotonically, so the ascending tail is
        // the hot path; out-of-order/duplicate ids fall back to binary
        // search instead of a linear scan (O(N^2) on a common tag).
        match node.notes.last().copied() {
            Some(last) if note > last => node.notes.push(note),
            Some(last) if note == last => {}
            _ => match node.notes.binary_search(&note) {
                Ok(_) => {}
                Err(pos) => node.notes.insert(pos, note),
            },
        }
    }

    /// Add one note's full tag set. A note carrying both `a` and `a/b` counts
    /// once for `a`'s subtree, so `recursive` is a note count, not a path count.
    pub fn add_note(&mut self, keys: &[TagKey], note: NodeId) {
        let mut flat = true;
        for key in keys {
            let key_str = key.as_str();
            if key_str.as_bytes().contains(&b'/') {
                flat = false;
                break;
            }
        }
        if flat {
            for key in keys {
                let node = self.node_mut(key.as_str());
                node.direct += 1;
                node.recursive += 1;
                Self::push_note(node, note);
            }
            return;
        }
        for key in keys {
            let node = self.node_mut(key.as_str());
            node.direct += 1;
            Self::push_note(node, note);
        }
        let mut seen: Vec<&str> = Vec::with_capacity(keys.len() * 2);
        for key in keys {
            for path in key.ancestors().chain(std::iter::once(key.as_str())) {
                if !seen.contains(&path) {
                    seen.push(path);
                    self.node_mut(path).recursive += 1;
                }
            }
        }
    }

    /// Remove one note's full tag set, pruning branches nothing else holds.
    pub fn remove_note(&mut self, keys: &[TagKey], note: NodeId) {
        let mut seen: Vec<&str> = Vec::with_capacity(keys.len() * 2);
        for key in keys {
            for path in key.ancestors().chain(std::iter::once(key.as_str())) {
                if seen.contains(&path) {
                    continue;
                }
                seen.push(path);
                let leaf = keys.iter().any(|key| key.as_str() == path);
                self.release(path, note, leaf);
            }
        }
    }

    fn release(&mut self, key: &str, note: NodeId, leaf: bool) {
        let Some(node) = self.nodes.get_mut(key) else {
            return;
        };
        node.recursive = node.recursive.saturating_sub(1);
        if leaf {
            node.direct = node.direct.saturating_sub(1);
            if let Ok(pos) = node.notes.binary_search(&note) {
                node.notes.remove(pos);
            }
        }
        let empty = node.recursive == 0;
        if empty {
            self.nodes.remove(key);
        }
    }

    pub fn counts(&self) -> impl Iterator<Item = (&str, u64, u64)> + '_ {
        let mut entries: Vec<(&CompactString, &TagNode)> = self.nodes.iter().collect();
        entries.sort_unstable_by(|a, b| a.0.cmp(b.0));
        entries
            .into_iter()
            .map(|(key, node)| (key.as_str(), node.direct, node.recursive))
    }

    pub fn notes(&self, key: &str) -> &[NodeId] {
        self.nodes
            .get(key)
            .map_or(&[], |node| node.notes.as_slice())
    }

    /// Notes carrying `key`, any descendant, or both — a group row's scope.
    ///
    /// Descendants are a contiguous prefix range (`key/…`), so this is one
    /// BTreeMap walk, not a scan of every tag.
    pub fn subtree_notes(&self, key: &str) -> Vec<NodeId> {
        let mut out: BTreeSet<NodeId> = self.notes(key).iter().copied().collect();
        let prefix = format!("{key}/");
        for (path, node) in &self.nodes {
            if path.starts_with(&prefix) {
                out.extend(node.notes.iter().copied());
            }
        }
        out.into_iter().collect()
    }

    /// Keys starting with `prefix`, most-used first, then alphabetical.
    pub fn prefix(&self, prefix: &str, limit: usize) -> Vec<(&str, u64)> {
        let mut hits: Vec<(&str, u64)> = self
            .nodes
            .iter()
            .filter(|(key, _)| key.starts_with(prefix))
            .map(|(key, node)| (key.as_str(), node.recursive))
            .collect();
        hits.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(b.0)));
        hits.truncate(limit);
        hits
    }
}

/// Parse the tag list a note carries into canonical keys, skipping tokens the
/// identity layer rejects and collapsing spellings that canonicalize together
/// (`#Ideas` + `#ideas`) so per-note counts stay exact.
#[cfg(test)]
pub(crate) fn tag_keys(tags: &basalt_types::StringList) -> Vec<TagKey> {
    tag_keys_iter(tags.iter().map(|tag| tag.as_str()))
}

/// Parse an iterator of raw tag spellings into canonical keys.
pub(crate) fn tag_keys_iter<'a>(tags: impl IntoIterator<Item = &'a str>) -> Vec<TagKey> {
    let mut keys = Vec::new();
    tag_keys_into(tags, &mut keys);
    keys
}

/// Parse canonical tag keys into a reusable scratch buffer.
pub(crate) fn tag_keys_into<'a>(
    tags: impl IntoIterator<Item = &'a str>,
    out: &mut Vec<TagKey>,
) {
    out.clear();
    out.extend(tags.into_iter().filter_map(|tag| TagKey::parse(tag).ok()));
    out.sort_unstable();
    out.dedup();
}

#[cfg(test)]
mod tests {
    use super::*;
    use basalt_types::StringList;

    fn key(raw: &str) -> TagKey {
        TagKey::parse(raw).expect("valid tag")
    }

    #[test]
    fn ancestors_count_recursively_and_leaves_count_directly() {
        let mut index = TagIndex::default();
        index.add_note(&[key("a/b/c")], NodeId::new(1));
        let counts: Vec<(&str, u64, u64)> = index.counts().collect();
        assert_eq!(counts, vec![("a", 0, 1), ("a/b", 0, 1), ("a/b/c", 1, 1)]);
    }

    #[test]
    fn removing_the_last_holder_prunes_the_branch() {
        let mut index = TagIndex::default();
        index.add_note(&[key("a/b")], NodeId::new(1));
        index.add_note(&[key("a/b")], NodeId::new(2));
        assert_eq!(index.notes("a/b").len(), 2);

        index.remove_note(&[key("a/b")], NodeId::new(1));
        assert_eq!(index.notes("a/b"), &[NodeId::new(2)]);
        assert_eq!(
            index.counts().collect::<Vec<_>>(),
            vec![("a", 0, 1), ("a/b", 1, 1)]
        );

        index.remove_note(&[key("a/b")], NodeId::new(2));
        assert_eq!(index.counts().count(), 0, "empty nodes are pruned");
    }

    #[test]
    fn subtree_notes_unions_the_key_and_every_descendant() {
        let mut index = TagIndex::default();
        index.add_note(&[key("a"), key("a/b")], NodeId::new(1));
        index.add_note(&[key("a/b/c")], NodeId::new(2));
        index.add_note(&[key("other")], NodeId::new(3));

        assert_eq!(
            index.subtree_notes("a"),
            vec![NodeId::new(1), NodeId::new(2)]
        );
        assert_eq!(
            index.subtree_notes("a/b"),
            vec![NodeId::new(1), NodeId::new(2)],
            "a note carrying both parent and child is listed once"
        );
        assert_eq!(index.subtree_notes("a/b/c"), vec![NodeId::new(2)]);
        assert!(index.subtree_notes("missing").is_empty());
    }

    #[test]
    fn prefix_prefers_the_most_used_key() {
        let mut index = TagIndex::default();
        index.add_note(&[key("mainframe/test")], NodeId::new(1));
        index.add_note(&[key("mainframe")], NodeId::new(2));
        index.add_note(&[key("mainframe")], NodeId::new(3));
        assert_eq!(
            index.prefix("mainframe", 10),
            vec![("mainframe", 3), ("mainframe/test", 1)]
        );
        assert!(index.prefix("nope", 10).is_empty());
    }

    #[test]
    fn notes_stay_sorted_for_out_of_order_ids_and_dedupe() {
        let mut index = TagIndex::default();
        index.add_note(&[key("shared")], NodeId::new(3));
        index.add_note(&[key("shared")], NodeId::new(1));
        index.add_note(&[key("shared")], NodeId::new(3));
        index.add_note(&[key("shared")], NodeId::new(2));
        assert_eq!(
            index.notes("shared"),
            &[NodeId::new(1), NodeId::new(2), NodeId::new(3)]
        );
        index.remove_note(&[key("shared")], NodeId::new(2));
        assert_eq!(index.notes("shared"), &[NodeId::new(1), NodeId::new(3)]);
    }

    #[test]
    fn tag_keys_skips_tokens_that_are_not_tags() {
        let tags: StringList = vec![
            CompactString::from("Project"),
            CompactString::from("fff"),
            CompactString::from("a/b"),
        ]
        .into();
        let keys: Vec<String> = tag_keys(&tags)
            .iter()
            .map(|key| key.as_str().to_string())
            .collect();
        assert_eq!(keys, vec!["a/b", "project"]);
    }

    #[test]
    fn canonical_duplicate_spellings_count_once() {
        let tags: StringList =
            vec![CompactString::from("Idea"), CompactString::from("idea")].into();
        let keys = tag_keys(&tags);
        assert_eq!(keys.len(), 1, "one canonical key per note");

        let mut index = TagIndex::default();
        index.add_note(&keys, NodeId::new(1));
        assert_eq!(
            index.counts().collect::<Vec<_>>(),
            vec![("idea", 1, 1)],
            "direct counts the note, not the spelling"
        );

        index.remove_note(&keys, NodeId::new(1));
        assert_eq!(index.counts().count(), 0, "remove clears the same key");
    }
}
