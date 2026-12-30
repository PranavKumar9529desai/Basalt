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

/// An append-only flat string interner.
///
/// Strings live back-to-back in one `bytes` buffer; `offsets` holds the
/// cumulative byte ends (len = count + 1), and `string_to_id` indexes ids into
/// that buffer. Serializes only the string sequence under the historical
/// `id_to_string` key; the reverse map is rebuilt on deserialize.
#[derive(Debug)]
pub struct StringArena {
    bytes: String,
    offsets: Vec<u32>,
    string_to_id: HashTable<u32>,
    hasher: DefaultHashBuilder,
}

impl Default for StringArena {
    fn default() -> Self {
        Self::new()
    }
}

impl Clone for StringArena {
    fn clone(&self) -> Self {
        let mut cloned = Self::new();
        for s in self.all_strings() {
            cloned.get_or_insert(s);
        }
        cloned
    }
}

impl Serialize for StringArena {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        use serde::ser::{SerializeSeq, SerializeStruct};
        struct Strings<'a>(&'a StringArena);
        impl Serialize for Strings<'_> {
            fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
                let mut seq = serializer.serialize_seq(Some(self.0.len()))?;
                for s in self.0.all_strings() {
                    seq.serialize_element(s)?;
                }
                seq.end()
            }
        }
        let mut state = serializer.serialize_struct("StringArena", 1)?;
        state.serialize_field("id_to_string", &Strings(self))?;
        state.end()
    }
}

impl<'de> Deserialize<'de> for StringArena {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        #[derive(Deserialize)]
        struct Raw {
            id_to_string: Vec<String>,
        }
        let raw = Raw::deserialize(deserializer)?;
        let mut arena = StringArena::new();
        for s in raw.id_to_string {
            let hash = arena.hasher.hash_one(s.as_str());
            let exists = {
                let bytes = &arena.bytes;
                let offsets = &arena.offsets;
                arena
                    .string_to_id
                    .find(hash, |&id| arena_str_at(bytes, offsets, id) == Some(s.as_str()))
                    .is_some()
            };
            let id = arena.len() as u32;
            arena.append_str(&s);
            if !exists {
                let bytes = &arena.bytes;
                let offsets = &arena.offsets;
                arena.string_to_id.insert_unique(hash, id, |&existing| {
                    let text = arena_str_at(bytes, offsets, existing).unwrap_or("");
                    arena.hasher.hash_one(text)
                });
            }
        }
        Ok(arena)
    }
}

#[inline]
fn arena_str_at<'a>(bytes: &'a str, offsets: &[u32], id: u32) -> Option<&'a str> {
    let i = id as usize;
    let start = *offsets.get(i)? as usize;
    let end = *offsets.get(i + 1)? as usize;
    bytes.get(start..end)
}

impl StringArena {
    pub fn new() -> Self {
        Self {
            bytes: String::new(),
            offsets: vec![0],
            string_to_id: HashTable::new(),
            hasher: DefaultHashBuilder::default(),
        }
    }

    /// Empty arena with capacity reserved for `values` strings totalling
    /// roughly `bytes` bytes, for streaming a persisted dictionary without
    /// staging an intermediate `Vec<String>`.
    pub fn with_capacity_hint(values: usize, bytes: usize) -> Self {
        let mut offsets = Vec::with_capacity(values.saturating_add(1));
        offsets.push(0);
        Self {
            bytes: String::with_capacity(bytes),
            offsets,
            string_to_id: HashTable::with_capacity(values),
            hasher: DefaultHashBuilder::default(),
        }
    }

    /// Append the next persisted dictionary entry at the next sequential id
    /// without staging a `String`. Duplicate strings are appended but only
    /// the first id is indexed, matching [`Self::deserialize`].
    pub fn push_loaded(&mut self, s: &str) -> NodeId {
        let id = self.len() as u32;
        let hash = self.hasher.hash_one(s);
        let exists = {
            let bytes = &self.bytes;
            let offsets = &self.offsets;
            self.string_to_id
                .find(hash, |&existing| {
                    arena_str_at(bytes, offsets, existing) == Some(s)
                })
                .is_some()
        };
        self.append_str(s);
        if !exists {
            let bytes = &self.bytes;
            let offsets = &self.offsets;
            self.string_to_id.insert_unique(hash, id, |&existing| {
                let text = arena_str_at(bytes, offsets, existing).unwrap_or("");
                self.hasher.hash_one(text)
            });
        }
        NodeId::new(id)
    }

    /// Append a persisted dictionary entry known to be unique in this arena.
    /// Skips the duplicate probe that [`Self::push_loaded`] performs for
    /// arbitrary serialized sequences.
    pub fn push_loaded_unique(&mut self, s: &str) -> NodeId {
        let id = self.len() as u32;
        let hash = self.hasher.hash_one(s);
        self.append_str(s);
        let bytes = &self.bytes;
        let offsets = &self.offsets;
        let hasher = &self.hasher;
        self.string_to_id.insert_unique(hash, id, |&existing| {
            let text = arena_str_at(bytes, offsets, existing).unwrap_or("");
            hasher.hash_one(text)
        });
        NodeId::new(id)
    }

    fn append_str(&mut self, s: &str) {
        self.bytes.push_str(s);
        self.offsets.push(self.bytes.len() as u32);
    }

    /// Reserve space for at least `additional` more interned strings.
    pub fn reserve(&mut self, additional: usize) {
        if additional == 0 {
            return;
        }
        self.offsets.reserve(additional);
        self.bytes.reserve(additional.saturating_mul(16));
        self.string_to_id.reserve(additional, |&id| {
            let text = arena_str_at(&self.bytes, &self.offsets, id).unwrap_or("");
            self.hasher.hash_one(text)
        });
    }

    /// Release excess capacity after a bulk load.
    pub fn shrink_to_fit(&mut self) {
        self.bytes.shrink_to_fit();
        self.offsets.shrink_to_fit();
        let bytes = &self.bytes;
        let offsets = &self.offsets;
        let hasher = &self.hasher;
        self.string_to_id.shrink_to_fit(|&id| {
            hasher.hash_one(arena_str_at(bytes, offsets, id).unwrap_or(""))
        });
    }

    pub fn get_or_insert(&mut self, s: &str) -> NodeId {
        let hash = self.hasher.hash_one(s);
        {
            let bytes = &self.bytes;
            let offsets = &self.offsets;
            if let Some(&id) = self
                .string_to_id
                .find(hash, |&id| arena_str_at(bytes, offsets, id) == Some(s))
            {
                return NodeId::new(id);
            }
        }

        let id = self.len() as u32;
        self.append_str(s);
        let bytes = &self.bytes;
        let offsets = &self.offsets;
        self.string_to_id.insert_unique(hash, id, |&existing| {
            let text = arena_str_at(bytes, offsets, existing).unwrap_or("");
            self.hasher.hash_one(text)
        });
        NodeId::new(id)
    }

    pub fn get_id(&self, s: &str) -> Option<NodeId> {
        let hash = self.hasher.hash_one(s);
        self.string_to_id
            .find(hash, |&id| {
                arena_str_at(&self.bytes, &self.offsets, id) == Some(s)
            })
            .copied()
            .map(NodeId::new)
    }

    pub fn get_string(&self, id: NodeId) -> Option<&str> {
        arena_str_at(&self.bytes, &self.offsets, id.as_u32())
    }

    pub fn len(&self) -> usize {
        self.offsets.len().saturating_sub(1)
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    /// Returns all interned strings in insertion order.
    pub fn all_strings(&self) -> impl Iterator<Item = &str> {
        (0..self.len() as u32).map(move |id| {
            arena_str_at(&self.bytes, &self.offsets, id).unwrap_or("")
        })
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
