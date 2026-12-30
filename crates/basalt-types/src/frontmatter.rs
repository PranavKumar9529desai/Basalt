use std::collections::HashSet;

use serde::{Deserialize, Serialize};

use crate::{Span, TypedValue};

/// The logical type of a frontmatter property value.
///
/// Mirrors Obsidian's six property types (text, list, number, checkbox,
/// date, date & time) plus a link-aware text type so `[[Note]]` values are
/// first-class graph/backlink edges. Backs the typed property registry
/// (ADR-015 rule 5).
#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum PropertyType {
    Text,
    List,
    Number,
    Checkbox,
    Date,
    DateTime,
    Link,
}

/// A frontmatter property value — the same unified `TypedValue` used by the
/// DQL engine (ADR-023 Phase 2). `TypedValue::Null` represents an explicit
/// null / empty value.
pub type FrontmatterValue = TypedValue;

impl FrontmatterValue {
    /// The logical `PropertyType` of a value. `Null` (an explicit empty / null
    /// value) has no type.
    pub fn property_type(&self) -> Option<PropertyType> {
        match self {
            TypedValue::Text { .. } => Some(PropertyType::Text),
            TypedValue::List { .. } => Some(PropertyType::List),
            TypedValue::Number { .. } => Some(PropertyType::Number),
            TypedValue::Checkbox { .. } => Some(PropertyType::Checkbox),
            TypedValue::Date { .. } => Some(PropertyType::Date),
            TypedValue::DateTime { .. } => Some(PropertyType::DateTime),
            TypedValue::Link { .. } => Some(PropertyType::Link),
            // Duration/object are DQL expression values, never YAML
            // frontmatter (see `yaml_to_typed`).
            TypedValue::Duration { .. } | TypedValue::Object { .. } => None,
            TypedValue::Null => None,
        }
    }
}

/// A single parsed frontmatter property with UTF-16 (`CodeMirror`) spans.
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FrontmatterEntry {
    pub key: String,
    pub value: FrontmatterValue,
    /// UTF-16 span of the key text (excludes the trailing `:`).
    pub key_span: Span,
    /// UTF-16 span of the value text (suitable for surgical replacement).
    pub value_span: Span,
}

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum FrontmatterDiagnosticKind {
    MalformedValue,
    TypeMismatch,
    /// The block is not YAML at all. The model carries no entries; the editor
    /// falls back to the raw block so the text stays editable.
    InvalidYaml,
}

/// A non-fatal issue found while parsing. The model is still returned so the
/// UI can show the value and offer a fix (ADR-015 rule 3: never block editing).
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FrontmatterDiagnostic {
    pub kind: FrontmatterDiagnosticKind,
    pub message: String,
    pub span: Span,
}

/// The structured, typed result of parsing a note's frontmatter.
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct FrontmatterModel {
    pub entries: Vec<FrontmatterEntry>,
    pub diagnostics: Vec<FrontmatterDiagnostic>,
    /// UTF-16 span of the whole frontmatter block (incl. opening/closing
    /// fences). `null` when there is no frontmatter. Lets the editor gate
    /// reparses to the frontmatter region (ADR-015 rule 3).
    pub block_span: Option<Span>,
}

/// Compact format markers collected during the single frontmatter parse so
/// document classification and body projection never rescan the YAML header.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash)]
pub struct FrontmatterMarkers(u8);

impl FrontmatterMarkers {
    pub const EXCALIDRAW: Self = Self(1 << 0);
    pub const KANBAN: Self = Self(1 << 1);
    pub const CALENDAR: Self = Self(1 << 2);
    pub const TLDRAW: Self = Self(1 << 3);

    #[inline]
    #[must_use]
    pub const fn empty() -> Self {
        Self(0)
    }

    #[inline]
    #[must_use]
    pub const fn is_empty(self) -> bool {
        self.0 == 0
    }

    #[inline]
    #[must_use]
    pub const fn contains(self, marker: Self) -> bool {
        (self.0 & marker.0) == marker.0
    }

    #[inline]
    pub fn insert(&mut self, marker: Self) {
        self.0 |= marker.0;
    }

    #[inline]
    #[must_use]
    pub const fn union(self, other: Self) -> Self {
        Self(self.0 | other.0)
    }
}

impl std::ops::BitOr for FrontmatterMarkers {
    type Output = Self;

    #[inline]
    fn bitor(self, rhs: Self) -> Self {
        self.union(rhs)
    }
}

impl std::ops::BitOrAssign for FrontmatterMarkers {
    #[inline]
    fn bitor_assign(&mut self, rhs: Self) {
        self.insert(rhs);
    }
}

/// Borrowed streaming frontmatter event sink. The YAML fast path and the
/// `serde_yaml_ng` fallback both feed this same interface; implementations
/// encode directly into a blob/pool or a compact local staging table without
/// materializing intermediate key/value vectors.
pub trait FrontmatterSink {
    /// Start a new frontmatter document.
    fn start(&mut self);
    /// Discard everything emitted since [`Self::start`].
    fn abort(&mut self);
    /// Finalize the current frontmatter document.
    fn finish(&mut self);
    fn begin_property(&mut self, key: &str);
    fn value_null(&mut self);
    fn value_checkbox(&mut self, value: bool);
    fn value_number(&mut self, value: f64);
    fn value_text(&mut self, value: &str);
    fn value_date(&mut self, value: &str);
    fn value_datetime(&mut self, value: &str);
    fn value_link(&mut self, name: &str, path: &str);
    fn begin_list(&mut self);
    fn end_list(&mut self);
}

/// String interning backend for [`FrontmatterEncoder`].
pub trait FrontmatterStringSink {
    fn intern(&mut self, value: &str) -> u32;
    fn string_count(&self) -> usize;
    fn truncate_strings(&mut self, count: usize);
}

impl FrontmatterStringSink for FrontmatterPool {
    #[inline]
    fn intern(&mut self, value: &str) -> u32 {
        self.get_or_insert(value)
    }

    #[inline]
    fn string_count(&self) -> usize {
        self.len()
    }

    #[inline]
    fn truncate_strings(&mut self, count: usize) {
        self.truncate_to(count);
    }
}

impl FrontmatterStringSink for &mut FrontmatterPool {
    #[inline]
    fn intern(&mut self, value: &str) -> u32 {
        FrontmatterPool::get_or_insert(self, value)
    }

    #[inline]
    fn string_count(&self) -> usize {
        FrontmatterPool::len(self)
    }

    #[inline]
    fn truncate_strings(&mut self, count: usize) {
        FrontmatterPool::truncate_to(self, count);
    }
}

/// Flat per-note string table used on parallel Rayon workers. Strings are
/// appended in first-emission order (duplicates included) so remapping them
/// into the shared pool in order reproduces direct-pool insertion order
/// byte-for-byte, with zero per-pair `String`/`TypedValue` allocations.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct LocalStringTable {
    bytes: String,
    offsets: Vec<u32>,
}

impl LocalStringTable {
    #[must_use]
    pub fn new() -> Self {
        Self {
            bytes: String::new(),
            offsets: Vec::new(),
        }
    }

    #[inline]
    #[must_use]
    pub fn len(&self) -> usize {
        self.offsets.len()
    }

    #[inline]
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.offsets.is_empty()
    }

    #[inline]
    pub fn get(&self, id: u32) -> Option<&str> {
        let i = id as usize;
        let start = if i == 0 {
            0
        } else {
            *self.offsets.get(i - 1)? as usize
        };
        let end = *self.offsets.get(i)? as usize;
        self.bytes.get(start..end)
    }

    #[inline]
    fn push(&mut self, value: &str) -> u32 {
        let id = self.len() as u32;
        self.bytes.push_str(value);
        self.offsets.push(self.bytes.len() as u32);
        id
    }
}

impl FrontmatterStringSink for LocalStringTable {
    #[inline]
    fn intern(&mut self, value: &str) -> u32 {
        self.push(value)
    }

    #[inline]
    fn string_count(&self) -> usize {
        self.len()
    }

    #[inline]
    fn truncate_strings(&mut self, count: usize) {
        if count >= self.len() {
            return;
        }
        self.offsets.truncate(count);
        let byte_end = self.offsets.last().copied().unwrap_or(0) as usize;
        self.bytes.truncate(byte_end);
    }
}

/// Streams frontmatter bytecode directly into a `ThinVec<u8>` while interning
/// strings into any [`FrontmatterStringSink`]. The blob layout is byte-identical
/// to [`encode_typed_pairs`].
pub struct FrontmatterEncoder<S: FrontmatterStringSink> {
    strings: S,
    out: ThinVec<u8>,
    pair_count: u32,
    list_frames: Vec<(usize, u32)>,
    checkpoint: usize,
}

impl<S: FrontmatterStringSink> FrontmatterEncoder<S> {
    pub fn new(strings: S) -> Self {
        Self {
            strings,
            out: ThinVec::new(),
            pair_count: 0,
            list_frames: Vec::new(),
            checkpoint: 0,
        }
    }

    #[must_use]
    pub fn strings(&self) -> &S {
        &self.strings
    }

    pub fn into_parts(self) -> (FrontmatterBlob, S) {
        (FrontmatterBlob(self.out), self.strings)
    }

    #[inline]
    fn put_string(&mut self, value: &str) {
        let id = self.strings.intern(value);
        put_u32(&mut self.out, id);
    }

    #[inline]
    fn bump_parent_list(&mut self) {
        if let Some((_, count)) = self.list_frames.last_mut() {
            *count = count.saturating_add(1);
        }
    }

    #[inline]
    fn patch_u32(out: &mut [u8], pos: usize, value: u32) {
        if let Some(slot) = out.get_mut(pos..pos + 4) {
            slot.copy_from_slice(&value.to_le_bytes());
        }
    }
}

impl<S: FrontmatterStringSink> FrontmatterSink for FrontmatterEncoder<S> {
    fn start(&mut self) {
        self.checkpoint = self.strings.string_count();
        self.out.clear();
        self.out.push(BLOB_VERSION);
        put_u32(&mut self.out, 0);
        self.pair_count = 0;
        self.list_frames.clear();
    }

    fn abort(&mut self) {
        self.out.clear();
        self.strings.truncate_strings(self.checkpoint);
        self.pair_count = 0;
        self.list_frames.clear();
    }

    fn finish(&mut self) {
        let bytes = &mut self.out[..];
        Self::patch_u32(bytes, 1, self.pair_count);
    }

    fn begin_property(&mut self, key: &str) {
        self.put_string(key);
        self.pair_count = self.pair_count.saturating_add(1);
    }

    fn value_null(&mut self) {
        self.bump_parent_list();
        self.out.push(TAG_NULL);
    }

    fn value_checkbox(&mut self, value: bool) {
        self.bump_parent_list();
        self.out.push(TAG_CHECKBOX);
        self.out.push(u8::from(value));
    }

    fn value_number(&mut self, value: f64) {
        self.bump_parent_list();
        self.out.push(TAG_NUMBER);
        self.out.extend_from_slice(&value.to_le_bytes());
    }

    fn value_text(&mut self, value: &str) {
        self.bump_parent_list();
        self.out.push(TAG_TEXT);
        self.put_string(value);
    }

    fn value_date(&mut self, value: &str) {
        self.bump_parent_list();
        self.out.push(TAG_DATE);
        self.put_string(value);
    }

    fn value_datetime(&mut self, value: &str) {
        self.bump_parent_list();
        self.out.push(TAG_DATETIME);
        self.put_string(value);
    }

    fn value_link(&mut self, name: &str, path: &str) {
        self.bump_parent_list();
        self.out.push(TAG_LINK);
        self.put_string(name);
        self.put_string(path);
    }

    fn begin_list(&mut self) {
        self.bump_parent_list();
        self.out.push(TAG_LIST);
        let pos = self.out.len();
        put_u32(&mut self.out, 0);
        self.list_frames.push((pos, 0));
    }

    fn end_list(&mut self) {
        if let Some((pos, count)) = self.list_frames.pop() {
            let bytes = &mut self.out[..];
            Self::patch_u32(bytes, pos, count);
        }
    }
}

/// Compact per-note local frontmatter produced on parallel workers and
/// remapped into the vault's shared [`FrontmatterPool`] in note order.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LocalFrontmatter {
    strings: LocalStringTable,
    blob: FrontmatterBlob,
}

impl LocalFrontmatter {
    pub fn new(strings: LocalStringTable, blob: FrontmatterBlob) -> Self {
        Self { strings, blob }
    }

    #[must_use]
    pub fn blob(&self) -> &FrontmatterBlob {
        &self.blob
    }

    #[must_use]
    pub fn strings(&self) -> &LocalStringTable {
        &self.strings
    }

    /// Remap local string IDs into `pool` (in local first-emission order) and
    /// rewrite the blob's IDs in place. Returns the finalized blob.
    pub fn into_pool_blob(
        self,
        pool: &mut FrontmatterPool,
        scratch: &mut Vec<u32>,
    ) -> FrontmatterBlob {
        let Self { strings, mut blob } = self;
        let count = strings.len();
        scratch.clear();
        scratch.reserve(count);
        for id in 0..count as u32 {
            let text = strings.get(id).unwrap_or("");
            scratch.push(pool.get_or_insert(text));
        }
        if remap_blob_ids(blob.0.as_mut_slice(), scratch).is_err() {
            // Local encoder output is always valid; keep the blob intact if
            // a caller ever hands in a malformed local payload.
        }
        blob
    }
}

fn remap_id(bytes: &mut [u8], pos: &mut usize, map: &[u32]) -> Result<(), FrontmatterDecodeError> {
    let raw = bytes
        .get(*pos..*pos + 4)
        .ok_or(FrontmatterDecodeError::Truncated)?;
    let old = u32::from_le_bytes(raw.try_into().expect("4-byte slice"));
    let new = map.get(old as usize).copied().unwrap_or(old);
    bytes[*pos..*pos + 4].copy_from_slice(&new.to_le_bytes());
    *pos += 4;
    Ok(())
}

fn remap_value_ids(
    bytes: &mut [u8],
    pos: &mut usize,
    map: &[u32],
) -> Result<(), FrontmatterDecodeError> {
    let tag = *bytes.get(*pos).ok_or(FrontmatterDecodeError::Truncated)?;
    *pos += 1;
    match tag {
        TAG_NULL => Ok(()),
        TAG_TEXT | TAG_DATE | TAG_DATETIME => remap_id(bytes, pos, map),
        TAG_NUMBER => {
            let end = pos
                .checked_add(8)
                .ok_or(FrontmatterDecodeError::Truncated)?;
            if end > bytes.len() {
                return Err(FrontmatterDecodeError::Truncated);
            }
            *pos = end;
            Ok(())
        }
        TAG_CHECKBOX => {
            if *pos >= bytes.len() {
                return Err(FrontmatterDecodeError::Truncated);
            }
            *pos += 1;
            Ok(())
        }
        TAG_LINK => {
            remap_id(bytes, pos, map)?;
            remap_id(bytes, pos, map)
        }
        TAG_LIST => {
            let raw = bytes
                .get(*pos..*pos + 4)
                .ok_or(FrontmatterDecodeError::Truncated)?;
            let count = u32::from_le_bytes(raw.try_into().expect("4-byte slice")) as usize;
            *pos += 4;
            for _ in 0..count {
                remap_value_ids(bytes, pos, map)?;
            }
            Ok(())
        }
        other => Err(FrontmatterDecodeError::InvalidTag(other)),
    }
}

fn remap_blob_ids(bytes: &mut [u8], map: &[u32]) -> Result<(), FrontmatterDecodeError> {
    let mut pos = 0usize;
    let version = *bytes.get(pos).ok_or(FrontmatterDecodeError::Truncated)?;
    pos += 1;
    if version != BLOB_VERSION {
        return Err(FrontmatterDecodeError::VersionMismatch(version));
    }
    let raw = bytes
        .get(pos..pos + 4)
        .ok_or(FrontmatterDecodeError::Truncated)?;
    let count = u32::from_le_bytes(raw.try_into().expect("4-byte slice")) as usize;
    pos += 4;
    for _ in 0..count {
        remap_id(bytes, &mut pos, map)?;
        remap_value_ids(bytes, &mut pos, map)?;
    }
    if pos != bytes.len() {
        return Err(FrontmatterDecodeError::Truncated);
    }
    Ok(())
}
use hashbrown::{DefaultHashBuilder, HashTable};
use std::hash::BuildHasher;
use thin_vec::ThinVec;

/// Version of the compact per-note frontmatter encoding.
const BLOB_VERSION: u8 = 1;
const TAG_NULL: u8 = 0;
const TAG_TEXT: u8 = 1;
const TAG_NUMBER: u8 = 2;
const TAG_DATE: u8 = 3;
const TAG_DATETIME: u8 = 4;
const TAG_CHECKBOX: u8 = 5;
const TAG_LINK: u8 = 6;
const TAG_LIST: u8 = 7;

#[inline]
fn pool_str_at<'a>(bytes: &'a str, offsets: &[u32], id: u32) -> Option<&'a str> {
    let i = id as usize;
    let start = *offsets.get(i)? as usize;
    let end = *offsets.get(i + 1)? as usize;
    bytes.get(start..end)
}

/// Append-only flat string dictionary shared by a vault's encoded frontmatter.
/// Strings live back-to-back in one `bytes` buffer; `offsets` holds the
/// cumulative byte ends (len = count + 1) and `ids` maps each unique string to
/// its first id. Serializes as a plain sequence of strings.
#[derive(Debug, Clone)]
pub struct FrontmatterPool {
    bytes: String,
    offsets: Vec<u32>,
    ids: HashTable<u32>,
    hasher: DefaultHashBuilder,
}

impl Default for FrontmatterPool {
    fn default() -> Self {
        Self::new()
    }
}

impl PartialEq for FrontmatterPool {
    fn eq(&self, other: &Self) -> bool {
        self.len() == other.len() && self.values().eq(other.values())
    }
}

impl Eq for FrontmatterPool {}

impl Serialize for FrontmatterPool {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        use serde::ser::SerializeSeq;
        let mut seq = serializer.serialize_seq(Some(self.len()))?;
        for value in self.values() {
            seq.serialize_element(value)?;
        }
        seq.end()
    }
}

impl<'de> Deserialize<'de> for FrontmatterPool {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        Vec::<String>::deserialize(deserializer).map(Self::from_values)
    }
}

impl FrontmatterPool {
    pub fn new() -> Self {
        Self {
            bytes: String::new(),
            offsets: vec![0],
            ids: HashTable::new(),
            hasher: DefaultHashBuilder::default(),
        }
    }

    /// Empty pool with capacity reserved for `values` strings totalling roughly
    /// `bytes` bytes, for streaming a persisted dictionary without staging an
    /// intermediate `Vec<String>`.
    pub fn with_capacity_hint(values: usize, bytes: usize) -> Self {
        let mut offsets = Vec::with_capacity(values + 1);
        offsets.push(0);
        Self {
            bytes: String::with_capacity(bytes),
            offsets,
            ids: HashTable::with_capacity(values),
            hasher: DefaultHashBuilder::default(),
        }
    }

    /// Append the next persisted dictionary entry without staging a `String`.
    /// Returns the appended entry's id (duplicates are appended but only the
    /// first id is indexed, matching [`Self::from_values`]).
    pub fn push_loaded(&mut self, value: &str) -> u32 {
        let id = self.len() as u32;
        let hash = self.hasher.hash_one(value);
        let existing = {
            let bytes = &self.bytes;
            let offsets = &self.offsets;
            self.ids
                .find(hash, |&existing| {
                    pool_str_at(bytes, offsets, existing) == Some(value)
                })
                .is_some()
        };
        if !existing {
            let bytes = &self.bytes;
            let offsets = &self.offsets;
            self.ids.insert_unique(hash, id, |&existing| {
                let s = pool_str_at(bytes, offsets, existing).unwrap_or("");
                self.hasher.hash_one(s)
            });
        }
        self.append_value(value);
        id
    }

    pub fn from_values(values: Vec<String>) -> Self {
        let mut pool = Self::new();
        for (i, value) in values.into_iter().enumerate() {
            let existing = {
                let hash = pool.hasher.hash_one(value.as_str());
                let bytes = &pool.bytes;
                let offsets = &pool.offsets;
                pool.ids
                    .find(hash, |&id| {
                        pool_str_at(bytes, offsets, id) == Some(value.as_str())
                    })
                    .copied()
            };
            if existing.is_none() {
                let hash = pool.hasher.hash_one(value.as_str());
                let bytes = &pool.bytes;
                let offsets = &pool.offsets;
                pool.ids.insert_unique(hash, i as u32, |&id| {
                    let s = pool_str_at(bytes, offsets, id).unwrap_or("");
                    pool.hasher.hash_one(s)
                });
            }
            pool.append_value(&value);
        }
        pool
    }

    fn append_value(&mut self, value: &str) {
        self.bytes.push_str(value);
        self.offsets.push(self.bytes.len() as u32);
    }

    pub fn get_or_insert(&mut self, s: &str) -> u32 {
        let hash = self.hasher.hash_one(s);
        {
            let bytes = &self.bytes;
            let offsets = &self.offsets;
            if let Some(&id) = self
                .ids
                .find(hash, |&id| pool_str_at(bytes, offsets, id) == Some(s))
            {
                return id;
            }
        }
        let id = self.len() as u32;
        self.append_value(s);
        let bytes = &self.bytes;
        let offsets = &self.offsets;
        self.ids.insert_unique(hash, id, |&existing| {
            let s = pool_str_at(bytes, offsets, existing).unwrap_or("");
            self.hasher.hash_one(s)
        });
        id
    }

    /// Truncate the dictionary back to `count` entries, restoring a
    /// [`FrontmatterEncoder`] checkpoint after a failed fast-path parse.
    pub fn truncate_to(&mut self, count: usize) {
        if count >= self.len() {
            return;
        }
        let byte_end = self.offsets[count] as usize;
        self.offsets.truncate(count + 1);
        self.bytes.truncate(byte_end);
        let id_limit = count as u32;
        self.ids.retain(|id| *id < id_limit);
    }

    /// Release excess capacity after a bulk load.
    pub fn shrink_to_fit(&mut self) {
        self.bytes.shrink_to_fit();
        self.offsets.shrink_to_fit();
        let bytes = &self.bytes;
        let offsets = &self.offsets;
        let hasher = &self.hasher;
        self.ids
            .shrink_to_fit(|&id| hasher.hash_one(pool_str_at(bytes, offsets, id).unwrap_or("")));
    }

    pub fn get(&self, s: &str) -> Option<u32> {
        let hash = self.hasher.hash_one(s);
        self.ids
            .find(hash, |&id| {
                pool_str_at(&self.bytes, &self.offsets, id) == Some(s)
            })
            .copied()
    }
    pub fn get_str(&self, id: u32) -> Option<&str> {
        pool_str_at(&self.bytes, &self.offsets, id)
    }
    pub fn len(&self) -> usize {
        self.offsets.len().saturating_sub(1)
    }
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
    pub fn values(&self) -> impl Iterator<Item = &str> + '_ {
        (0..self.len() as u32)
            .map(move |id| pool_str_at(&self.bytes, &self.offsets, id).unwrap_or(""))
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct FrontmatterBlob(pub ThinVec<u8>);

impl Serialize for FrontmatterBlob {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_bytes(self.0.as_slice())
    }
}

impl<'de> Deserialize<'de> for FrontmatterBlob {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct BlobVisitor;
        impl<'de> serde::de::Visitor<'de> for BlobVisitor {
            type Value = FrontmatterBlob;

            fn expecting(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                f.write_str("a byte sequence")
            }

            fn visit_bytes<E: serde::de::Error>(self, bytes: &[u8]) -> Result<Self::Value, E> {
                let mut out = ThinVec::with_capacity(bytes.len());
                out.extend_from_slice(bytes);
                Ok(FrontmatterBlob(out))
            }

            fn visit_byte_buf<E: serde::de::Error>(self, bytes: Vec<u8>) -> Result<Self::Value, E> {
                Ok(FrontmatterBlob(bytes.into_iter().collect()))
            }

            fn visit_seq<A: serde::de::SeqAccess<'de>>(
                self,
                mut seq: A,
            ) -> Result<Self::Value, A::Error> {
                let mut out = ThinVec::with_capacity(seq.size_hint().unwrap_or(0).min(4096));
                while let Some(byte) = seq.next_element::<u8>()? {
                    out.push(byte);
                }
                Ok(FrontmatterBlob(out))
            }
        }
        deserializer.deserialize_bytes(BlobVisitor)
    }
}

impl AsRef<[u8]> for FrontmatterBlob {
    fn as_ref(&self) -> &[u8] {
        self.0.as_slice()
    }
}

/// Logical value kind reported by [`FrontmatterBlob::visit_property_kinds`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BlobValueKind {
    Null,
    Text,
    Number,
    Date,
    DateTime,
    Checkbox,
    Link,
    List,
}

impl BlobValueKind {
    fn from_tag(tag: u8) -> Option<Self> {
        Some(match tag {
            TAG_NULL => Self::Null,
            TAG_TEXT => Self::Text,
            TAG_NUMBER => Self::Number,
            TAG_DATE => Self::Date,
            TAG_DATETIME => Self::DateTime,
            TAG_CHECKBOX => Self::Checkbox,
            TAG_LINK => Self::Link,
            TAG_LIST => Self::List,
            _ => return None,
        })
    }

    /// The logical property type for typed values; `Null` has no type.
    #[must_use]
    pub fn property_type(self) -> Option<PropertyType> {
        Some(match self {
            Self::Null => return None,
            Self::Text => PropertyType::Text,
            Self::Number => PropertyType::Number,
            Self::Date => PropertyType::Date,
            Self::DateTime => PropertyType::DateTime,
            Self::Checkbox => PropertyType::Checkbox,
            Self::Link => PropertyType::Link,
            Self::List => PropertyType::List,
        })
    }
}

impl FrontmatterBlob {
    pub fn as_slice(&self) -> &[u8] {
        &self.0
    }
    pub fn len(&self) -> usize {
        self.0.len()
    }
    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    /// Visit every encoded property's key and logical value kind without
    /// allocating or exposing the binary wire tags. Keys borrow directly from
    /// `pool`; visiting a malformed blob returns the decode error.
    pub fn visit_property_kinds<'a>(
        &self,
        pool: &'a FrontmatterPool,
        visit: impl FnMut(&'a str, BlobValueKind),
    ) -> Result<(), FrontmatterDecodeError> {
        Self::visit_property_kinds_bytes(&self.0, pool, visit)
    }

    /// Slice form of [`Self::visit_property_kinds`] for callers holding raw
    /// encoded bytes (e.g. packed vault metadata) without allocating a blob.
    pub fn visit_property_kinds_bytes<'a>(
        bytes: &[u8],
        pool: &'a FrontmatterPool,
        mut visit: impl FnMut(&'a str, BlobValueKind),
    ) -> Result<(), FrontmatterDecodeError> {
        let mut c = Cursor { bytes, pos: 0 };
        check_version(&mut c)?;
        let count = c.u32()? as usize;
        let pool_len = pool.len() as u32;
        for _ in 0..count {
            let key_id = c.u32()?;
            let key = pool
                .get_str(key_id)
                .ok_or(FrontmatterDecodeError::IdOutOfBounds {
                    id: key_id,
                    pool_len,
                })?;
            let tag = c.u8()?;
            let kind =
                BlobValueKind::from_tag(tag).ok_or(FrontmatterDecodeError::InvalidTag(tag))?;
            visit(key, kind);
            c.skip_value_with_tag(tag, pool_len)?;
        }
        if c.pos != bytes.len() {
            return Err(FrontmatterDecodeError::Truncated);
        }
        Ok(())
    }
}

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum FrontmatterDecodeError {
    #[error("truncated frontmatter blob")]
    Truncated,
    #[error("invalid frontmatter tag {0}")]
    InvalidTag(u8),
    #[error("frontmatter pool id {id} exceeds pool length {pool_len}")]
    IdOutOfBounds { id: u32, pool_len: u32 },
    #[error("unsupported frontmatter blob version {0}")]
    VersionMismatch(u8),
}
#[derive(Debug, Clone, PartialEq)]
pub struct DecodedFrontmatterProperty {
    pub key_id: Option<u32>,
    pub key: String,
    pub value: TypedValue,
}

fn put_u32(out: &mut ThinVec<u8>, n: u32) {
    out.extend_from_slice(&n.to_le_bytes());
}
fn put_pool(out: &mut ThinVec<u8>, pool: &mut FrontmatterPool, s: &str) {
    put_u32(out, pool.get_or_insert(s));
}

fn encode_value(out: &mut ThinVec<u8>, value: &TypedValue, pool: &mut FrontmatterPool) {
    match value {
        TypedValue::Null => out.push(TAG_NULL),
        TypedValue::Text { value } => {
            out.push(TAG_TEXT);
            put_pool(out, pool, value.as_str());
        }
        TypedValue::Number { value } => {
            out.push(TAG_NUMBER);
            out.extend_from_slice(&value.to_le_bytes());
        }
        TypedValue::Date { value } => {
            out.push(TAG_DATE);
            put_pool(out, pool, value.as_str());
        }
        TypedValue::DateTime { value } => {
            out.push(TAG_DATETIME);
            put_pool(out, pool, value.as_str());
        }
        TypedValue::Checkbox { value } => {
            out.push(TAG_CHECKBOX);
            out.push(u8::from(*value));
        }
        TypedValue::Link { name, path } => {
            out.push(TAG_LINK);
            put_pool(out, pool, name);
            put_pool(out, pool, path);
        }
        TypedValue::List { items } => {
            out.push(TAG_LIST);
            put_u32(out, items.len() as u32);
            for item in items {
                encode_value(out, item, pool);
            }
        }
        // Not produced by YAML decoding; encode their display form so the
        // cache format stays total for manually-constructed values.
        TypedValue::Duration { value } => {
            out.push(TAG_TEXT);
            put_pool(out, pool, &value.to_text());
        }
        TypedValue::Object { value } => {
            out.push(TAG_TEXT);
            let text = value
                .iter()
                .map(|(k, v)| format!("{k}: {v:?}"))
                .collect::<Vec<_>>()
                .join(", ");
            put_pool(out, pool, &format!("{{ {text} }}"));
        }
    }
}

pub fn encode_typed_pairs(
    pairs: &[(String, TypedValue)],
    pool: &mut FrontmatterPool,
) -> FrontmatterBlob {
    let mut out = ThinVec::new();
    out.push(BLOB_VERSION);
    put_u32(&mut out, pairs.len() as u32);
    for (key, value) in pairs {
        put_pool(&mut out, pool, key);
        encode_value(&mut out, value, pool);
    }
    FrontmatterBlob(out)
}

struct Cursor<'a> {
    bytes: &'a [u8],
    pos: usize,
}
impl<'a> Cursor<'a> {
    fn take(&mut self, n: usize) -> Result<&'a [u8], FrontmatterDecodeError> {
        let end = self
            .pos
            .checked_add(n)
            .ok_or(FrontmatterDecodeError::Truncated)?;
        let bytes = self
            .bytes
            .get(self.pos..end)
            .ok_or(FrontmatterDecodeError::Truncated)?;
        self.pos = end;
        Ok(bytes)
    }
    fn u8(&mut self) -> Result<u8, FrontmatterDecodeError> {
        Ok(self.take(1)?[0])
    }
    fn u32(&mut self) -> Result<u32, FrontmatterDecodeError> {
        Ok(u32::from_le_bytes(self.take(4)?.try_into().unwrap()))
    }
    fn check_id(&mut self, pool_len: u32) -> Result<(), FrontmatterDecodeError> {
        let id = self.u32()?;
        if id < pool_len {
            Ok(())
        } else {
            Err(FrontmatterDecodeError::IdOutOfBounds { id, pool_len })
        }
    }
    fn string_ref<'p>(
        &mut self,
        pool: &'p FrontmatterPool,
    ) -> Result<&'p str, FrontmatterDecodeError> {
        let id = self.u32()?;
        pool.get_str(id)
            .ok_or(FrontmatterDecodeError::IdOutOfBounds {
                id,
                pool_len: pool.len() as u32,
            })
    }
    fn string(&mut self, pool: &FrontmatterPool) -> Result<String, FrontmatterDecodeError> {
        self.string_ref(pool).map(str::to_owned)
    }
    fn skip_value(&mut self, pool_len: u32) -> Result<(), FrontmatterDecodeError> {
        let tag = self.u8()?;
        self.skip_value_with_tag(tag, pool_len)
    }
    fn skip_value_with_tag(
        &mut self,
        tag: u8,
        pool_len: u32,
    ) -> Result<(), FrontmatterDecodeError> {
        match tag {
            TAG_NULL => Ok(()),
            TAG_TEXT | TAG_DATE | TAG_DATETIME => self.check_id(pool_len),
            TAG_NUMBER => self.take(8).map(|_| ()),
            TAG_CHECKBOX => match self.u8()? {
                0 | 1 => Ok(()),
                b => Err(FrontmatterDecodeError::InvalidTag(b)),
            },
            TAG_LINK => {
                self.check_id(pool_len)?;
                self.check_id(pool_len)
            }
            TAG_LIST => {
                let count = self.u32()? as usize;
                if count > self.bytes.len().saturating_sub(self.pos) {
                    return Err(FrontmatterDecodeError::Truncated);
                }
                for _ in 0..count {
                    self.skip_value(pool_len)?;
                }
                Ok(())
            }
            tag => Err(FrontmatterDecodeError::InvalidTag(tag)),
        }
    }
    fn value(&mut self, pool: &FrontmatterPool) -> Result<TypedValue, FrontmatterDecodeError> {
        Ok(match self.u8()? {
            TAG_NULL => TypedValue::Null,
            TAG_TEXT => TypedValue::Text {
                value: self.string(pool)?.into(),
            },
            TAG_NUMBER => TypedValue::Number {
                value: f64::from_le_bytes(self.take(8)?.try_into().unwrap()),
            },
            TAG_DATE => TypedValue::Date {
                value: self.string(pool)?.into(),
            },
            TAG_DATETIME => TypedValue::DateTime {
                value: self.string(pool)?.into(),
            },
            TAG_CHECKBOX => match self.u8()? {
                0 => TypedValue::Checkbox { value: false },
                1 => TypedValue::Checkbox { value: true },
                b => return Err(FrontmatterDecodeError::InvalidTag(b)),
            },
            TAG_LINK => TypedValue::Link {
                name: Box::new(self.string(pool)?),
                path: Box::new(self.string(pool)?),
            },
            TAG_LIST => {
                let count = self.u32()? as usize;
                let mut items =
                    Vec::with_capacity(count.min(self.bytes.len().saturating_sub(self.pos)));
                for _ in 0..count {
                    items.push(self.value(pool)?);
                }
                TypedValue::List { items }
            }
            tag => return Err(FrontmatterDecodeError::InvalidTag(tag)),
        })
    }
}

fn check_version(c: &mut Cursor<'_>) -> Result<(), FrontmatterDecodeError> {
    let version = c.u8()?;
    if version == BLOB_VERSION {
        Ok(())
    } else {
        Err(FrontmatterDecodeError::VersionMismatch(version))
    }
}

pub fn decode_frontmatter_properties_projected(
    bytes: &[u8],
    pool: &FrontmatterPool,
    projected_ids: Option<&HashSet<u32>>,
) -> Result<Vec<DecodedFrontmatterProperty>, FrontmatterDecodeError> {
    let mut c = Cursor { bytes, pos: 0 };
    check_version(&mut c)?;
    let count = c.u32()? as usize;
    let capacity = projected_ids.map_or(count.min(bytes.len().saturating_sub(c.pos) / 5), |ids| {
        ids.len().min(count)
    });
    let mut properties = Vec::with_capacity(capacity);
    for _ in 0..count {
        let key_id = c.u32()?;
        let key = pool
            .get_str(key_id)
            .ok_or(FrontmatterDecodeError::IdOutOfBounds {
                id: key_id,
                pool_len: pool.len() as u32,
            })?;
        if projected_ids.is_some_and(|ids| !ids.contains(&key_id)) {
            c.skip_value(pool.len() as u32)?;
        } else {
            properties.push(DecodedFrontmatterProperty {
                key_id: Some(key_id),
                key: key.to_owned(),
                value: c.value(pool)?,
            });
        }
    }
    if c.pos != bytes.len() {
        return Err(FrontmatterDecodeError::Truncated);
    }
    Ok(properties)
}

pub fn decode_frontmatter_pairs_projected(
    bytes: &[u8],
    pool: &FrontmatterPool,
    projected_ids: Option<&HashSet<u32>>,
) -> Result<Vec<(String, TypedValue)>, FrontmatterDecodeError> {
    Ok(
        decode_frontmatter_properties_projected(bytes, pool, projected_ids)?
            .into_iter()
            .map(|property| (property.key, property.value))
            .collect(),
    )
}

pub fn decode_frontmatter_pairs(
    bytes: &[u8],
    pool: &FrontmatterPool,
) -> Result<Vec<(String, TypedValue)>, FrontmatterDecodeError> {
    decode_frontmatter_pairs_projected(bytes, pool, None)
}

pub fn validate_blob(bytes: &[u8], pool_len: u32) -> Result<(), FrontmatterDecodeError> {
    let mut c = Cursor { bytes, pos: 0 };
    check_version(&mut c)?;
    let count = c.u32()? as usize;
    if count > bytes.len().saturating_sub(c.pos) / 5 {
        return Err(FrontmatterDecodeError::Truncated);
    }
    for _ in 0..count {
        c.check_id(pool_len)?;
        c.skip_value(pool_len)?;
    }
    if c.pos != bytes.len() {
        return Err(FrontmatterDecodeError::Truncated);
    }
    Ok(())
}

#[cfg(test)]
mod blob_tests {
    use super::*;

    #[test]
    fn encoded_values_round_trip_and_validate_ids() {
        let values = vec![
            ("null".into(), TypedValue::Null),
            (
                "text".into(),
                TypedValue::Text {
                    value: "hello".into(),
                },
            ),
            ("number".into(), TypedValue::Number { value: 2.5 }),
            (
                "date".into(),
                TypedValue::Date {
                    value: "2026-10-19".into(),
                },
            ),
            (
                "datetime".into(),
                TypedValue::DateTime {
                    value: "2026-10-19T10:00".into(),
                },
            ),
            ("checkbox".into(), TypedValue::Checkbox { value: true }),
            (
                "link".into(),
                TypedValue::Link {
                    name: Box::new("Note".to_string()),
                    path: Box::new("Note.md".to_string()),
                },
            ),
            (
                "list".into(),
                TypedValue::List {
                    items: vec![TypedValue::Null, TypedValue::Text { value: "x".into() }],
                },
            ),
        ];
        let mut pool = FrontmatterPool::new();
        let blob = encode_typed_pairs(&values, &mut pool);
        assert_eq!(
            decode_frontmatter_pairs(blob.as_slice(), &pool).unwrap(),
            values
        );
        assert!(validate_blob(blob.as_slice(), pool.len() as u32).is_ok());
        assert!(matches!(
            decode_frontmatter_pairs(&[BLOB_VERSION, 1, 0, 0, 0, 99, 0, 0, 0], &pool),
            Err(FrontmatterDecodeError::IdOutOfBounds { .. })
        ));
        assert!(matches!(
            validate_blob(
                &[BLOB_VERSION, 1, 0, 0, 0, 0, 0, 0, 0, TAG_TEXT, 1, 0, 0, 0],
                1
            ),
            Err(FrontmatterDecodeError::IdOutOfBounds { id: 1, pool_len: 1 })
        ));
    }

    #[test]
    fn projected_decode_skips_values_and_reports_malformed_blob() {
        let values = vec![
            (
                "skip".into(),
                TypedValue::List {
                    items: vec![TypedValue::Text {
                        value: "nested".into(),
                    }],
                },
            ),
            (
                "keep".into(),
                TypedValue::Text {
                    value: "value".into(),
                },
            ),
        ];
        let mut pool = FrontmatterPool::new();
        let blob = encode_typed_pairs(&values, &mut pool);
        let projected = HashSet::from([pool.get("keep").unwrap()]);
        assert_eq!(
            decode_frontmatter_pairs_projected(blob.as_slice(), &pool, Some(&projected)).unwrap(),
            vec![values[1].clone()]
        );
        let empty = HashSet::new();
        assert!(
            decode_frontmatter_pairs_projected(blob.as_slice(), &pool, Some(&empty))
                .unwrap()
                .is_empty()
        );
        assert!(
            decode_frontmatter_pairs_projected(&[BLOB_VERSION, 1, 0, 0, 0], &pool, None).is_err()
        );
    }

    #[test]
    fn visitor_reports_property_names_and_kinds_without_wire_tags() {
        let values = vec![
            ("plain".into(), TypedValue::Text { value: "x".into() }),
            ("flag".into(), TypedValue::Checkbox { value: true }),
            (
                "items".into(),
                TypedValue::List {
                    items: vec![TypedValue::Number { value: 1.0 }],
                },
            ),
            ("empty".into(), TypedValue::Null),
        ];
        let mut pool = FrontmatterPool::new();
        let blob = encode_typed_pairs(&values, &mut pool);
        let mut seen = Vec::new();
        blob.visit_property_kinds(&pool, |key, kind| seen.push((key.to_string(), kind)))
            .unwrap();
        assert_eq!(
            seen,
            vec![
                ("plain".to_string(), BlobValueKind::Text),
                ("flag".to_string(), BlobValueKind::Checkbox),
                ("items".to_string(), BlobValueKind::List),
                ("empty".to_string(), BlobValueKind::Null),
            ]
        );
        assert_eq!(BlobValueKind::Null.property_type(), None);
        assert_eq!(
            BlobValueKind::DateTime.property_type(),
            Some(PropertyType::DateTime)
        );
    }
}
