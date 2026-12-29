use hashbrown::{DefaultHashBuilder, HashTable};
use serde::{Deserialize, Serialize};
use std::hash::{BuildHasher, Hash, Hasher};
use std::num::NonZeroU32;

/// Index of an interned string in a [`StringArena`].
///
/// A newtype over `u32` so a raw integer can't accidentally be used where a
/// node id is expected. Backed by `NonZeroU32` (stored value + 1) so the
/// all-ones `u32::MAX` sentinel stays unrepresentable and
/// `size_of::<Option<NodeId>>() == 4`. Serializes as a plain JSON number,
/// keeping the wire/cache shape identical.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub struct NodeId(NonZeroU32);

impl NodeId {
    /// Create a node id. `u32::MAX` is reserved as the layout sentinel and is
    /// rejected cleanly with a panic (the arena can never hold that many ids).
    #[inline]
    #[must_use]
    pub fn new(id: u32) -> Self {
        Self::try_new(id).expect("NodeId overflow: u32::MAX is reserved")
    }

    /// Fallible constructor for callers handling malformed persisted ids.
    #[inline]
    #[must_use]
    pub fn try_new(id: u32) -> Option<Self> {
        NonZeroU32::new(id.wrapping_add(1)).map(Self)
    }

    /// Raw index as `u32`.
    #[inline]
    #[must_use]
    pub const fn as_u32(self) -> u32 {
        self.0.get() - 1
    }

    /// Raw index as `usize` for slice/map indexing.
    #[inline]
    #[must_use]
    pub const fn index(self) -> usize {
        self.as_u32() as usize
    }
}

impl Default for NodeId {
    fn default() -> Self {
        Self::new(0)
    }
}

impl From<u32> for NodeId {
    fn from(id: u32) -> Self {
        Self::new(id)
    }
}

impl From<NodeId> for u32 {
    fn from(id: NodeId) -> Self {
        id.as_u32()
    }
}

impl Hash for NodeId {
    fn hash<H: Hasher>(&self, state: &mut H) {
        self.as_u32().hash(state);
    }
}

impl Serialize for NodeId {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_u32(self.as_u32())
    }
}

impl<'de> Deserialize<'de> for NodeId {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let id = u32::deserialize(deserializer)?;
        Self::try_new(id).ok_or_else(|| serde::de::Error::custom("NodeId u32::MAX is reserved"))
    }
}

impl std::fmt::Display for NodeId {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.as_u32())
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
        self.id_to_string.get(id.index())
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

    #[test]
    fn node_id_has_niche_and_keeps_wire_shape() {
        assert_eq!(std::mem::size_of::<NodeId>(), 4);
        assert_eq!(std::mem::size_of::<Option<NodeId>>(), 4);
        assert_eq!(NodeId::new(0).as_u32(), 0);
        assert_eq!(NodeId::new(1).index(), 1);
        assert_eq!(NodeId::new(u32::MAX - 1).as_u32(), u32::MAX - 1);
        assert_eq!(NodeId::try_new(u32::MAX), None);
        assert!(std::panic::catch_unwind(|| NodeId::new(u32::MAX)).is_err());
        assert_eq!(serde_json::to_string(&NodeId::new(7)).unwrap(), "7");
        assert_eq!(serde_json::from_str::<NodeId>("7").unwrap(), NodeId::new(7));
        assert!(serde_json::from_str::<NodeId>(&u32::MAX.to_string()).is_err());
    }
}
