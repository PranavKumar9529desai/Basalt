use hashbrown::{DefaultHashBuilder, HashTable};
use serde::{Deserialize, Serialize};
use std::hash::BuildHasher;

/// Index of an interned string in a [`StringArena`].
///
/// A newtype over `u32` so a raw integer can't accidentally be used where a
/// node id is expected. `#[serde(transparent)]` keeps the wire/cache format as
/// a plain JSON number, so the on-disk `VaultCache` layout is unchanged.
#[derive(
    Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Default, Serialize, Deserialize,
)]
#[serde(transparent)]
pub struct NodeId(pub u32);

impl NodeId {
    pub const fn new(id: u32) -> Self {
        NodeId(id)
    }
}

impl From<u32> for NodeId {
    fn from(id: u32) -> Self {
        NodeId(id)
    }
}

impl std::fmt::Display for NodeId {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.0)
    }
}

/// An append-only string interner.
/// Serializes only `id_to_string`; `string_to_id` is rebuilt on deserialize.
#[derive(Debug, Default, Clone, Serialize)]
pub struct StringArena {
    id_to_string: Vec<String>,
    #[serde(skip)]
    string_to_id: HashTable<u32>,
    #[serde(skip)]
    hasher: DefaultHashBuilder,
}

impl<'de> Deserialize<'de> for StringArena {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        // Only the Vec is stored on disk; rebuild the reverse map from it.
        #[derive(Deserialize)]
        struct Raw {
            id_to_string: Vec<String>,
        }
        let raw = Raw::deserialize(deserializer)?;
        let mut string_to_id = HashTable::with_capacity(raw.id_to_string.len());
        let hasher = DefaultHashBuilder::default();
        for (i, s) in raw.id_to_string.iter().enumerate() {
            let id = i as u32;
            let hash = hasher.hash_one(s);
            string_to_id.insert_unique(hash, id, |&existing| {
                hasher.hash_one(&raw.id_to_string[existing as usize])
            });
        }
        Ok(StringArena {
            id_to_string: raw.id_to_string,
            string_to_id,
            hasher,
        })
    }
}

impl StringArena {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn get_or_insert(&mut self, s: &str) -> NodeId {
        let hash = self.hasher.hash_one(s);
        if let Some(&id) = self
            .string_to_id
            .find(hash, |&id| self.id_to_string[id as usize] == s)
        {
            return NodeId::new(id);
        }

        let id = self.id_to_string.len() as u32;
        self.id_to_string.push(s.to_owned());
        let id_to_string = &self.id_to_string;
        let hasher = &self.hasher;
        self.string_to_id.insert_unique(hash, id, |&existing| {
            hasher.hash_one(&id_to_string[existing as usize])
        });
        NodeId::new(id)
    }

    pub fn get_id(&self, s: &str) -> Option<NodeId> {
        let hash = self.hasher.hash_one(s);
        self.string_to_id
            .find(hash, |&id| self.id_to_string[id as usize] == s)
            .copied()
            .map(NodeId::new)
    }

    pub fn get_string(&self, id: NodeId) -> Option<&String> {
        self.id_to_string.get(id.0 as usize)
    }

    pub fn len(&self) -> usize {
        self.id_to_string.len()
    }

    pub fn is_empty(&self) -> bool {
        self.id_to_string.is_empty()
    }

    /// Returns all interned strings in insertion order.
    pub fn all_strings(&self) -> impl Iterator<Item = &String> {
        self.id_to_string.iter()
    }
}

#[cfg(test)]
mod tests {
    use super::{NodeId, StringArena};

    #[test]
    fn serde_round_trip_rebuilds_lookup_without_changing_wire_shape() {
        let mut arena = StringArena::new();
        assert_eq!(arena.get_or_insert("notes/a.md"), NodeId::new(0));
        assert_eq!(arena.get_or_insert("notes/a.md"), NodeId::new(0));
        assert_eq!(
            serde_json::to_string(&arena).unwrap(),
            r#"{"id_to_string":["notes/a.md"]}"#
        );

        let mut restored: StringArena =
            serde_json::from_str(r#"{"id_to_string":["notes/a.md"]}"#).unwrap();
        assert_eq!(restored.get_id("notes/a.md"), Some(NodeId::new(0)));
        assert_eq!(restored.get_or_insert("notes/b.md"), NodeId::new(1));
    }
}
