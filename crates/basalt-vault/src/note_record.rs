//! Compact vault-internal note storage: a parser/persistence `FileMetadata`
//! DTO converts on ingest into a `NoteRecord` whose links, tags and embeds are
//! 4-byte interned symbol ids (`ThinVec<SymId>`), cutting the 363k-link working
//! set roughly 6x versus inline `CompactString` arrays.

use basalt_graph::NodeId;
use crate::asset_index::NoteReferenceSource;
use basalt_types::{
    CompactString, DocumentKind, FileMetadata, FrontmatterBlob, FrontmatterPool, InlineFields,
    StringList, TaskData, ThinVec,
};
use serde::{Deserialize, Serialize};

/// Index into the vault's shared metadata symbol pool.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub(crate) struct SymId(u32);

impl SymId {
    #[inline]
    pub(crate) fn new(id: u32) -> Self {
        Self(id)
    }

    #[inline]
    pub(crate) fn raw(self) -> u32 {
        self.0
    }
}

pub(crate) type SymbolPool = FrontmatterPool;

/// Rare per-note fields boxed out of the hot [`NoteRecord`] core. Most notes
/// have none of these, so keeping them behind one optional box saves ~400 KB
/// of inline vector headers across a 25k-note vault.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct NoteExtras {
    aliases: StringList,
    inline_fields: InlineFields,
    tasks: ThinVec<TaskData>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(crate) struct NoteRecord {
    #[serde(skip)]
    pub(crate) node_id: NodeId,
    frontmatter: Option<FrontmatterBlob>,
    /// Tags, links, and embeds packed into one allocation: tags
    /// `[..tag_len]`, links `[tag_len..tag_len + link_len]`, embeds after.
    symbols: ThinVec<SymId>,
    tag_len: u32,
    link_len: u32,
    extras: Option<Box<NoteExtras>>,
    leaf_kind: Option<DocumentKind>,
}

struct RowReader<'a> {
    bytes: &'a [u8],
    pos: usize,
}

impl<'a> RowReader<'a> {
    #[inline]
    fn new(bytes: &'a [u8]) -> Self {
        Self { bytes, pos: 0 }
    }

    #[inline]
    fn u8(&mut self) -> Result<u8, postcard::Error> {
        let byte = *self
            .bytes
            .get(self.pos)
            .ok_or(postcard::Error::DeserializeUnexpectedEnd)?;
        self.pos += 1;
        Ok(byte)
    }

    #[inline]
    fn take(&mut self, len: usize) -> Result<&'a [u8], postcard::Error> {
        let end = self
            .pos
            .checked_add(len)
            .ok_or(postcard::Error::DeserializeUnexpectedEnd)?;
        let slice = self
            .bytes
            .get(self.pos..end)
            .ok_or(postcard::Error::DeserializeUnexpectedEnd)?;
        self.pos = end;
        Ok(slice)
    }

    #[inline]
    fn varint_u32(&mut self) -> Result<u32, postcard::Error> {
        let mut out = 0u32;
        for i in 0..5 {
            let val = self.u8()?;
            out |= ((val & 0x7f) as u32) << (7 * i);
            if val & 0x80 == 0 {
                if i == 4 && val > 0x0f {
                    return Err(postcard::Error::DeserializeBadVarint);
                }
                return Ok(out);
            }
        }
        Err(postcard::Error::DeserializeBadVarint)
    }

    #[inline]
    fn varint_usize(&mut self) -> Result<usize, postcard::Error> {
        let mut out = 0u64;
        for i in 0..10 {
            let val = self.u8()?;
            out |= ((val & 0x7f) as u64) << (7 * i);
            if val & 0x80 == 0 {
                if i == 9 && val > 1 {
                    return Err(postcard::Error::DeserializeBadVarint);
                }
                return usize::try_from(out).map_err(|_| postcard::Error::DeserializeBadVarint);
            }
        }
        Err(postcard::Error::DeserializeBadVarint)
    }

    #[inline]
    fn string(&mut self) -> Result<&'a str, postcard::Error> {
        let len = self.varint_usize()?;
        let bytes = self.take(len)?;
        std::str::from_utf8(bytes).map_err(|_| postcard::Error::DeserializeBadUtf8)
    }

    #[inline]
    fn compact_string_list(&mut self) -> Result<StringList, postcard::Error> {
        let count = self.varint_usize()?;
        if count > self.bytes.len().saturating_sub(self.pos) {
            return Err(postcard::Error::DeserializeUnexpectedEnd);
        }
        let mut out = ThinVec::with_capacity(count);
        for _ in 0..count {
            out.push(CompactString::from(self.string()?));
        }
        Ok(out)
    }

    #[inline]
    fn inline_fields(&mut self) -> Result<InlineFields, postcard::Error> {
        let count = self.varint_usize()?;
        if count > self.bytes.len().saturating_sub(self.pos) {
            return Err(postcard::Error::DeserializeUnexpectedEnd);
        }
        let mut out = ThinVec::with_capacity(count);
        for _ in 0..count {
            let key = CompactString::from(self.string()?);
            let value = CompactString::from(self.string()?);
            out.push((key, value));
        }
        Ok(out)
    }

    #[inline]
    fn tasks(&mut self) -> Result<ThinVec<TaskData>, postcard::Error> {
        let count = self.varint_usize()?;
        if count == 0 {
            return Ok(ThinVec::new());
        }
        if count > self.bytes.len().saturating_sub(self.pos) {
            return Err(postcard::Error::DeserializeUnexpectedEnd);
        }
        let mut out = ThinVec::with_capacity(count);
        for _ in 0..count {
            let (task, rest) =
                postcard::take_from_bytes::<TaskData>(&self.bytes[self.pos..])?;
            self.pos = self.bytes.len() - rest.len();
            out.push(task);
        }
        Ok(out)
    }

    #[inline]
    fn leaf_kind(&mut self) -> Result<Option<DocumentKind>, postcard::Error> {
        match self.u8()? {
            0 => Ok(None),
            1 => {
                let text = self.string()?;
                DocumentKind::from_wire(text)
                    .map(Some)
                    .ok_or(postcard::Error::DeserializeBadEncoding)
            }
            _ => Err(postcard::Error::DeserializeBadOption),
        }
    }
}

#[inline]
fn push_varint_u32(buf: &mut Vec<u8>, mut value: u32) {
    loop {
        let byte = (value & 0x7f) as u8;
        value >>= 7;
        if value == 0 {
            buf.push(byte);
            return;
        }
        buf.push(byte | 0x80);
    }
}

#[inline]
fn push_varint_usize(buf: &mut Vec<u8>, value: usize) {
    let mut value = value as u64;
    loop {
        let byte = (value & 0x7f) as u8;
        value >>= 7;
        if value == 0 {
            buf.push(byte);
            return;
        }
        buf.push(byte | 0x80);
    }
}

impl NoteRecord {
    /// Encode the compact row payload used in `notes_metadata`: postcard
    /// varints for lengths/ids with the three symbol slices packed into one
    /// fixed-width buffer.
    pub(crate) fn encode_row(&self, buf: &mut Vec<u8>) -> Result<(), postcard::Error> {
        match &self.frontmatter {
            Some(blob) => {
                buf.push(1);
                let bytes = blob.as_slice();
                push_varint_usize(buf, bytes.len());
                buf.extend_from_slice(bytes);
            }
            None => buf.push(0),
        }
        push_varint_usize(buf, self.symbols.len());
        push_varint_u32(buf, self.tag_len);
        push_varint_u32(buf, self.link_len);
        for sym in &self.symbols {
            buf.extend_from_slice(&sym.raw().to_le_bytes());
        }
        let (aliases, inline_fields, tasks) = self.extras.as_deref().map_or(
            (&[][..], &[][..], &[][..]),
            |extras| (
                extras.aliases.as_slice(),
                extras.inline_fields.as_slice(),
                extras.tasks.as_slice(),
            ),
        );
        push_varint_usize(buf, aliases.len());
        for alias in aliases {
            push_varint_usize(buf, alias.len());
            buf.extend_from_slice(alias.as_bytes());
        }
        push_varint_usize(buf, inline_fields.len());
        for (key, value) in inline_fields {
            push_varint_usize(buf, key.len());
            buf.extend_from_slice(key.as_bytes());
            push_varint_usize(buf, value.len());
            buf.extend_from_slice(value.as_bytes());
        }
        push_varint_usize(buf, tasks.len());
        for task in tasks {
            let out = postcard::to_extend(task, std::mem::take(buf))?;
            *buf = out;
        }
        match self.leaf_kind {
            None => buf.push(0),
            Some(kind) => {
                buf.push(1);
                let text = kind.as_str();
                push_varint_usize(buf, text.len());
                buf.extend_from_slice(text.as_bytes());
            }
        }
        Ok(())
    }

    /// Fast path decode for [`Self::encode_row`].
    pub(crate) fn decode_row(bytes: &[u8]) -> Result<Self, postcard::Error> {
        let mut r = RowReader::new(bytes);
        let frontmatter = match r.u8()? {
            0 => None,
            1 => {
                let len = r.varint_usize()?;
                let raw = r.take(len)?;
                let mut out = ThinVec::with_capacity(raw.len());
                out.extend_from_slice(raw);
                Some(FrontmatterBlob(out))
            }
            _ => return Err(postcard::Error::DeserializeBadOption),
        };
        let symbol_count = r.varint_usize()?;
        let tag_len = r.varint_u32()?;
        let link_len = r.varint_u32()?;
        if (tag_len as usize).saturating_add(link_len as usize) > symbol_count {
            return Err(postcard::Error::DeserializeBadEncoding);
        }
        if symbol_count > r.bytes.len().saturating_sub(r.pos) / 4 {
            return Err(postcard::Error::DeserializeUnexpectedEnd);
        }
        let raw = r.take(symbol_count * 4)?;
        let mut symbols = ThinVec::with_capacity(symbol_count);
        for chunk in raw.as_chunks::<4>().0 {
            symbols.push(SymId::new(u32::from_le_bytes(*chunk)));
        }
        let aliases = r.compact_string_list()?;
        let inline_fields = r.inline_fields()?;
        let tasks = r.tasks()?;
        let extras = (!aliases.is_empty() || !inline_fields.is_empty() || !tasks.is_empty())
            .then(|| {
                Box::new(NoteExtras {
                    aliases,
                    inline_fields,
                    tasks,
                })
            });
        let leaf_kind = r.leaf_kind()?;
        if r.pos != bytes.len() {
            return Err(postcard::Error::DeserializeBadEncoding);
        }
        Ok(Self {
            node_id: NodeId::default(),
            frontmatter,
            symbols,
            tag_len,
            link_len,
            extras,
            leaf_kind,
        })
    }

    pub(crate) fn from_metadata(
        node_id: NodeId,
        meta: FileMetadata,
        symbols: &mut SymbolPool,
    ) -> Self {
        let FileMetadata {
            frontmatter,
            tags,
            links,
            embeds,
            aliases,
            inline_fields,
            tasks,
            leaf_kind,
        } = meta;
        let mut packed: Vec<SymId> = Vec::with_capacity(tags.len() + links.len() + embeds.len());
        for s in tags.iter() {
            packed.push(SymId::new(symbols.get_or_insert(s.as_str())));
        }
        let tag_len = packed.len() as u32;
        for s in links.iter() {
            packed.push(SymId::new(symbols.get_or_insert(s.as_str())));
        }
        let link_len = packed.len() as u32 - tag_len;
        for s in embeds.iter() {
            packed.push(SymId::new(symbols.get_or_insert(s.as_str())));
        }
        let extras = (!aliases.is_empty() || !inline_fields.is_empty() || !tasks.is_empty())
            .then(|| {
                Box::new(NoteExtras {
                    aliases,
                    inline_fields,
                    tasks,
                })
            });
        Self {
            node_id,
            frontmatter,
            symbols: packed.into(),
            tag_len,
            link_len,
            extras,
            leaf_kind,
        }
    }

    /// Build a record from an already-resolved symbol id per list entry. Used
    /// by `VaultDb` incremental writes, where symbol ids are assigned against
    /// the persisted pool inside the same redb transaction.
    pub(crate) fn from_metadata_with_ids<F>(
        node_id: NodeId,
        meta: FileMetadata,
        mut symbol_id: F,
    ) -> Self
    where
        F: FnMut(&str) -> u32,
    {
        let FileMetadata {
            frontmatter,
            tags,
            links,
            embeds,
            aliases,
            inline_fields,
            tasks,
            leaf_kind,
        } = meta;
        let mut packed: Vec<SymId> = Vec::with_capacity(tags.len() + links.len() + embeds.len());
        for s in tags.iter() {
            packed.push(SymId::new(symbol_id(s.as_str())));
        }
        let tag_len = packed.len() as u32;
        for s in links.iter() {
            packed.push(SymId::new(symbol_id(s.as_str())));
        }
        let link_len = packed.len() as u32 - tag_len;
        for s in embeds.iter() {
            packed.push(SymId::new(symbol_id(s.as_str())));
        }
        let extras = (!aliases.is_empty() || !inline_fields.is_empty() || !tasks.is_empty())
            .then(|| {
                Box::new(NoteExtras {
                    aliases,
                    inline_fields,
                    tasks,
                })
            });
        Self {
            node_id,
            frontmatter,
            symbols: packed.into(),
            tag_len,
            link_len,
            extras,
            leaf_kind,
        }
    }

    pub(crate) fn node_id(&self) -> NodeId {
        self.node_id
    }

    pub(crate) fn set_node_id(&mut self, node_id: NodeId) {
        self.node_id = node_id;
    }

    pub(crate) fn frontmatter(&self) -> Option<&FrontmatterBlob> {
        self.frontmatter.as_ref()
    }

    pub(crate) fn clear_invalid_frontmatter(&mut self) -> bool {
        if self.frontmatter.is_some() {
            self.frontmatter = None;
            true
        } else {
            false
        }
    }

    pub(crate) fn aliases(&self) -> &[CompactString] {
        self.extras
            .as_deref()
            .map_or(&[], |extras| extras.aliases.as_slice())
    }

    pub(crate) fn inline_fields(&self) -> &[(CompactString, CompactString)] {
        self.extras
            .as_deref()
            .map_or(&[], |extras| extras.inline_fields.as_slice())
    }

    pub(crate) fn tasks(&self) -> &[TaskData] {
        self.extras
            .as_deref()
            .map_or(&[], |extras| extras.tasks.as_slice())
    }

    pub(crate) fn resolved<'a>(&'a self, symbols: &'a SymbolPool) -> MetadataRef<'a> {
        MetadataRef {
            record: self,
            symbols,
        }
    }

    #[inline]
    fn tag_slice(&self) -> &[SymId] {
        &self.symbols[..self.tag_len as usize]
    }

    #[inline]
    fn link_slice(&self) -> &[SymId] {
        let start = self.tag_len as usize;
        let end = start + self.link_len as usize;
        &self.symbols[start..end]
    }

    #[inline]
    fn embed_slice(&self) -> &[SymId] {
        let start = self.tag_len as usize + self.link_len as usize;
        &self.symbols[start..]
    }

    pub(crate) fn tag_slices<'a>(&'a self, symbols: &'a SymbolPool) -> SymbolStrings<'a> {
        SymbolStrings {
            ids: self.tag_slice(),
            symbols,
        }
    }

    pub(crate) fn link_slices<'a>(&'a self, symbols: &'a SymbolPool) -> SymbolStrings<'a> {
        SymbolStrings {
            ids: self.link_slice(),
            symbols,
        }
    }

    pub(crate) fn embed_slices<'a>(&'a self, symbols: &'a SymbolPool) -> SymbolStrings<'a> {
        SymbolStrings {
            ids: self.embed_slice(),
            symbols,
        }
    }

    pub(crate) fn tag_ids(&self) -> &[SymId] {
        self.tag_slice()
    }

    pub(crate) fn link_ids(&self) -> &[SymId] {
        self.link_slice()
    }

    pub(crate) fn embed_ids(&self) -> &[SymId] {
        self.embed_slice()
    }

    pub(crate) fn tags_match(&self, symbols: &SymbolPool, tags: &StringList) -> bool {
        self.tag_slices(symbols).iter().eq(tags.iter().map(CompactString::as_str))
    }

    pub(crate) fn links_match(&self, symbols: &SymbolPool, links: &StringList) -> bool {
        self.link_slices(symbols).iter().eq(links.iter().map(CompactString::as_str))
    }

    pub(crate) fn embeds_match(&self, symbols: &SymbolPool, embeds: &StringList) -> bool {
        self.embed_slices(symbols).iter().eq(embeds.iter().map(CompactString::as_str))
    }

    pub(crate) fn leaf_kind(&self) -> Option<DocumentKind> {
        self.leaf_kind
    }

    pub(crate) fn to_metadata(&self, symbols: &SymbolPool) -> FileMetadata {
        let resolve = |ids: &[SymId]| -> StringList {
            ids.iter()
                .filter_map(|id| symbols.get_str(id.raw()))
                .map(CompactString::from)
                .collect::<Vec<_>>()
                .into()
        };
        FileMetadata {
            frontmatter: self.frontmatter.clone(),
            tags: resolve(self.tag_slice()),
            links: resolve(self.link_slice()),
            embeds: resolve(self.embed_slice()),
            aliases: self.aliases().iter().cloned().collect(),
            inline_fields: self.inline_fields().iter().cloned().collect(),
            tasks: self.tasks().iter().cloned().collect(),
            leaf_kind: self.leaf_kind,
        }
    }
}

/// Zero-copy read view over a note's compact record plus the vault symbol pool.
#[derive(Clone, Copy)]
pub struct MetadataRef<'a> {
    record: &'a NoteRecord,
    symbols: &'a SymbolPool,
}

impl<'a> MetadataRef<'a> {
    #[inline]
    pub fn node_id(&self) -> NodeId {
        self.record.node_id
    }

    #[inline]
    pub fn tags(&self) -> SymbolStrings<'a> {
        self.record.tag_slices(self.symbols)
    }

    #[inline]
    pub fn links(&self) -> SymbolStrings<'a> {
        self.record.link_slices(self.symbols)
    }

    #[inline]
    pub fn embeds(&self) -> SymbolStrings<'a> {
        self.record.embed_slices(self.symbols)
    }

    #[inline]
    pub fn aliases(&self) -> &'a [CompactString] {
        self.record.aliases()
    }

    #[inline]
    pub fn frontmatter(&self) -> Option<&'a FrontmatterBlob> {
        self.record.frontmatter.as_ref()
    }

    #[inline]
    pub fn inline_fields(&self) -> &'a [(CompactString, CompactString)] {
        self.record.inline_fields()
    }

    #[inline]
    pub fn tasks(&self) -> &'a [TaskData] {
        self.record.tasks()
    }

    #[inline]
    pub fn leaf_kind(&self) -> Option<DocumentKind> {
        self.record.leaf_kind
    }

    #[must_use]
    pub fn to_file_metadata(&self) -> FileMetadata {
        self.record.to_metadata(self.symbols)
    }
}

impl NoteReferenceSource for MetadataRef<'_> {
    fn for_each_embed(&self, f: &mut dyn FnMut(&str)) {
        for target in self.embeds().iter() {
            f(target);
        }
    }

    fn for_each_link(&self, f: &mut dyn FnMut(&str)) {
        for target in self.links().iter() {
            f(target);
        }
    }
}

impl std::fmt::Debug for MetadataRef<'_> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("MetadataRef")
            .field("node_id", &self.record.node_id)
            .field("tags", &self.tags().iter().collect::<Vec<_>>())
            .field("links", &self.links().iter().collect::<Vec<_>>())
            .field("leaf_kind", &self.record.leaf_kind)
            .finish()
    }
}

/// Borrowed sequence of interned symbol strings.
#[derive(Clone, Copy)]
pub struct SymbolStrings<'a> {
    ids: &'a [SymId],
    symbols: &'a SymbolPool,
}

impl<'a> SymbolStrings<'a> {
    #[inline]
    pub fn len(&self) -> usize {
        self.ids.len()
    }

    #[inline]
    pub fn is_empty(&self) -> bool {
        self.ids.is_empty()
    }

    #[inline]
    pub fn iter(&self) -> SymbolStringsIter<'a> {
        SymbolStringsIter {
            ids: self.ids.iter(),
            symbols: self.symbols,
        }
    }

    #[inline]
    pub fn contains(&self, needle: &str) -> bool {
        self.iter().any(|value| value == needle)
    }

    #[must_use]
    pub fn join(&self, separator: &str) -> String {
        self.iter().collect::<Vec<_>>().join(separator)
    }

    #[must_use]
    pub fn to_string_vec(&self) -> Vec<String> {
        self.iter().map(str::to_owned).collect()
    }
}

impl PartialEq<basalt_types::StringList> for SymbolStrings<'_> {
    fn eq(&self, other: &basalt_types::StringList) -> bool {
        self.iter().eq(other.iter().map(CompactString::as_str))
    }
}

impl std::fmt::Debug for SymbolStrings<'_> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_list().entries(self.iter()).finish()
    }
}

impl<'a> IntoIterator for SymbolStrings<'a> {
    type Item = &'a str;
    type IntoIter = SymbolStringsIter<'a>;

    fn into_iter(self) -> Self::IntoIter {
        self.iter()
    }
}

impl<'a> IntoIterator for &SymbolStrings<'a> {
    type Item = &'a str;
    type IntoIter = SymbolStringsIter<'a>;

    fn into_iter(self) -> Self::IntoIter {
        self.iter()
    }
}

pub struct SymbolStringsIter<'a> {
    ids: std::slice::Iter<'a, SymId>,
    symbols: &'a SymbolPool,
}

impl<'a> Iterator for SymbolStringsIter<'a> {
    type Item = &'a str;

    fn next(&mut self) -> Option<Self::Item> {
        for id in self.ids.by_ref() {
            if let Some(value) = self.symbols.get_str(id.raw()) {
                return Some(value);
            }
        }
        None
    }

    fn size_hint(&self) -> (usize, Option<usize>) {
        (0, Some(self.ids.len()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use basalt_types::TaskData;

    #[test]
    fn row_codec_round_trips_all_fields() {
        let mut pool = SymbolPool::new();
        let mut blob = ThinVec::new();
        blob.extend_from_slice(&[basalt_types::BLOB_VERSION, 0, 0, 0, 0]);
        let meta = FileMetadata {
            frontmatter: Some(FrontmatterBlob(blob)),
            tags: vec![CompactString::from("tag")].into(),
            links: vec![CompactString::from("Other.md")].into(),
            embeds: vec![CompactString::from("img.png")].into(),
            aliases: vec![CompactString::from("Alias")].into(),
            inline_fields: vec![(CompactString::from("k"), CompactString::from("v"))].into(),
            tasks: vec![TaskData {
                description: "task".to_string(),
                line: 2,
                ..Default::default()
            }]
            .into(),
            leaf_kind: Some(DocumentKind::Canvas),
        };
        let record = NoteRecord::from_metadata(NodeId::new(0), meta, &mut pool);
        let mut buf = Vec::new();
        record.encode_row(&mut buf).unwrap();
        let decoded = NoteRecord::decode_row(&buf).unwrap();
        assert_eq!(decoded.frontmatter(), record.frontmatter());
        assert_eq!(decoded.tag_ids(), record.tag_ids());
        assert_eq!(decoded.link_ids(), record.link_ids());
        assert_eq!(decoded.embed_ids(), record.embed_ids());
        assert_eq!(decoded.aliases(), record.aliases());
        assert_eq!(decoded.inline_fields(), record.inline_fields());
        assert_eq!(decoded.tasks(), record.tasks());
        assert_eq!(decoded.leaf_kind(), record.leaf_kind());
    }
}
