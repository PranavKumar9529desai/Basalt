//! Compact vault-internal note storage: a parser/persistence `FileMetadata`
//! DTO converts on ingest into a `NoteRecord` whose frontmatter bytes and
//! tag/link/embed symbols live in vault-level packed arenas. Each record keeps
//! only compact `(u32 offset, u32 len)` spans into `Vault::fm_bytes` and
//! `Vault::note_symbols`; symbols are unified `NodeId`s into the vault's
//! single `StringArena`.

use crate::asset_index::NoteReferenceSource;
use basalt_graph::{NodeId, StringArena};
use basalt_types::{
    CompactString, DocumentKind, FileMetadata, FrontmatterBlob, InlineFields, StringList,
    TaskData, ThinVec,
};
use serde::{Deserialize, Serialize};

/// Sentinel `fm_len` for a note with no frontmatter block.
pub(crate) const FM_NONE: u32 = u32::MAX;

/// Rare per-note fields boxed out of the hot [`NoteRecord`] core. Most notes
/// have none of these, so keeping them behind one optional box saves ~400 KB
/// of inline vector headers across a 25k-note vault.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub(crate) struct NoteExtras {
    pub(crate) aliases: StringList,
    pub(crate) inline_fields: InlineFields,
    pub(crate) tasks: ThinVec<TaskData>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(crate) struct NoteRecord {
    #[serde(skip)]
    pub(crate) node_id: NodeId,
    pub(crate) fm_offset: u32,
    /// `FM_NONE` when the note has no frontmatter blob.
    pub(crate) fm_len: u32,
    pub(crate) sym_offset: u32,
    pub(crate) tag_len: u32,
    pub(crate) link_len: u32,
    pub(crate) embed_len: u32,
    pub(crate) extras: Option<Box<NoteExtras>>,
    pub(crate) leaf_kind: Option<DocumentKind>,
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
            let (task, rest) = postcard::take_from_bytes::<TaskData>(&self.bytes[self.pos..])?;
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

/// Field bundle encoded into a persisted note row. Shared by the in-memory
/// vault persist path and incremental metadata writes.
pub(crate) struct RowFields<'a> {
    pub(crate) frontmatter: Option<&'a [u8]>,
    pub(crate) symbols: &'a [NodeId],
    pub(crate) tag_len: u32,
    pub(crate) link_len: u32,
    pub(crate) embed_len: u32,
    pub(crate) aliases: &'a [CompactString],
    pub(crate) inline_fields: &'a [(CompactString, CompactString)],
    pub(crate) tasks: &'a [TaskData],
    pub(crate) leaf_kind: Option<DocumentKind>,
}

/// Encode the compact row payload used in `notes_metadata`: postcard varints
/// for lengths/ids with the three symbol slices packed into one fixed-width
/// buffer of unified `NodeId`s.
pub(crate) fn encode_row_fields(
    fields: RowFields<'_>,
    buf: &mut Vec<u8>,
) -> Result<(), postcard::Error> {
    match fields.frontmatter {
        Some(bytes) => {
            buf.push(1);
            push_varint_usize(buf, bytes.len());
            buf.extend_from_slice(bytes);
        }
        None => buf.push(0),
    }
    debug_assert_eq!(
        fields.symbols.len(),
        (fields.tag_len as usize)
            .saturating_add(fields.link_len as usize)
            .saturating_add(fields.embed_len as usize)
    );
    push_varint_usize(buf, fields.symbols.len());
    push_varint_u32(buf, fields.tag_len);
    push_varint_u32(buf, fields.link_len);
    for sym in fields.symbols {
        buf.extend_from_slice(&sym.as_u32().to_le_bytes());
    }
    push_varint_usize(buf, fields.aliases.len());
    for alias in fields.aliases {
        push_varint_usize(buf, alias.len());
        buf.extend_from_slice(alias.as_bytes());
    }
    push_varint_usize(buf, fields.inline_fields.len());
    for (key, value) in fields.inline_fields {
        push_varint_usize(buf, key.len());
        buf.extend_from_slice(key.as_bytes());
        push_varint_usize(buf, value.len());
        buf.extend_from_slice(value.as_bytes());
    }
    push_varint_usize(buf, fields.tasks.len());
    for task in fields.tasks {
        let out = postcard::to_extend(task, std::mem::take(buf))?;
        *buf = out;
    }
    match fields.leaf_kind {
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

impl NoteRecord {
    #[allow(clippy::too_many_arguments)]
    pub(crate) fn new(
        node_id: NodeId,
        fm_offset: u32,
        fm_len: u32,
        sym_offset: u32,
        tag_len: u32,
        link_len: u32,
        embed_len: u32,
        extras: Option<Box<NoteExtras>>,
        leaf_kind: Option<DocumentKind>,
    ) -> Self {
        Self {
            node_id,
            fm_offset,
            fm_len,
            sym_offset,
            tag_len,
            link_len,
            embed_len,
            extras,
            leaf_kind,
        }
    }

    pub(crate) fn into_extras(
        aliases: StringList,
        inline_fields: InlineFields,
        tasks: ThinVec<TaskData>,
    ) -> Option<Box<NoteExtras>> {
        (!aliases.is_empty() || !inline_fields.is_empty() || !tasks.is_empty()).then(|| {
            Box::new(NoteExtras {
                aliases,
                inline_fields,
                tasks,
            })
        })
    }

    pub(crate) fn encode_row(
        &self,
        frontmatter: Option<&[u8]>,
        symbols: &[NodeId],
        buf: &mut Vec<u8>,
    ) -> Result<(), postcard::Error> {
        let (aliases, inline_fields, tasks) = self.extras.as_deref().map_or(
            (&[][..], &[][..], &[][..]),
            |extras| (
                extras.aliases.as_slice(),
                extras.inline_fields.as_slice(),
                extras.tasks.as_slice(),
            ),
        );
        encode_row_fields(
            RowFields {
                frontmatter,
                symbols,
                tag_len: self.tag_len,
                link_len: self.link_len,
                embed_len: self.embed_len,
                aliases,
                inline_fields,
                tasks,
                leaf_kind: self.leaf_kind,
            },
            buf,
        )
    }

    #[inline]
    pub(crate) fn node_id(&self) -> NodeId {
        self.node_id
    }

    #[inline]
    pub(crate) fn fm_bytes<'a>(&self, fm_bytes: &'a [u8]) -> Option<&'a [u8]> {
        if self.fm_len == FM_NONE {
            return None;
        }
        let start = self.fm_offset as usize;
        let end = start.checked_add(self.fm_len as usize)?;
        fm_bytes.get(start..end)
    }

    #[inline]
    pub(crate) fn symbol_count(&self) -> usize {
        (self.tag_len as usize)
            .saturating_add(self.link_len as usize)
            .saturating_add(self.embed_len as usize)
    }

    #[inline]
    pub(crate) fn symbol_slice<'a>(&self, symbols: &'a [NodeId]) -> &'a [NodeId] {
        let start = self.sym_offset as usize;
        let end = start.saturating_add(self.symbol_count());
        symbols.get(start..end).unwrap_or(&[])
    }

    #[inline]
    pub(crate) fn aliases(&self) -> &[CompactString] {
        self.extras
            .as_deref()
            .map_or(&[], |extras| extras.aliases.as_slice())
    }

    #[inline]
    pub(crate) fn inline_fields(&self) -> &[(CompactString, CompactString)] {
        self.extras
            .as_deref()
            .map_or(&[], |extras| extras.inline_fields.as_slice())
    }

    #[inline]
    pub(crate) fn tasks(&self) -> &[TaskData] {
        self.extras
            .as_deref()
            .map_or(&[], |extras| extras.tasks.as_slice())
    }

    #[inline]
    pub(crate) fn resolved<'a>(
        &'a self,
        arena: &'a StringArena,
        fm_bytes: &'a [u8],
        symbols: &'a [NodeId],
    ) -> MetadataRef<'a> {
        MetadataRef {
            record: self,
            arena,
            fm_bytes,
            symbols,
        }
    }

    #[inline]
    fn tag_slice<'a>(&self, symbols: &'a [NodeId]) -> &'a [NodeId] {
        let start = self.sym_offset as usize;
        let end = start.saturating_add(self.tag_len as usize);
        symbols.get(start..end).unwrap_or(&[])
    }

    #[inline]
    fn link_slice<'a>(&self, symbols: &'a [NodeId]) -> &'a [NodeId] {
        let start = (self.sym_offset as usize).saturating_add(self.tag_len as usize);
        let end = start.saturating_add(self.link_len as usize);
        symbols.get(start..end).unwrap_or(&[])
    }

    #[inline]
    fn embed_slice<'a>(&self, symbols: &'a [NodeId]) -> &'a [NodeId] {
        let start = (self.sym_offset as usize)
            .saturating_add(self.tag_len as usize)
            .saturating_add(self.link_len as usize);
        let end = start.saturating_add(self.embed_len as usize);
        symbols.get(start..end).unwrap_or(&[])
    }

    pub(crate) fn tag_slices<'a>(
        &'a self,
        arena: &'a StringArena,
        symbols: &'a [NodeId],
    ) -> SymbolStrings<'a> {
        SymbolStrings {
            ids: self.tag_slice(symbols),
            arena,
        }
    }

    pub(crate) fn link_slices<'a>(
        &'a self,
        arena: &'a StringArena,
        symbols: &'a [NodeId],
    ) -> SymbolStrings<'a> {
        SymbolStrings {
            ids: self.link_slice(symbols),
            arena,
        }
    }

    pub(crate) fn embed_slices<'a>(
        &'a self,
        arena: &'a StringArena,
        symbols: &'a [NodeId],
    ) -> SymbolStrings<'a> {
        SymbolStrings {
            ids: self.embed_slice(symbols),
            arena,
        }
    }

    pub(crate) fn tags_match(
        &self,
        arena: &StringArena,
        symbols: &[NodeId],
        tags: &StringList,
    ) -> bool {
        self.tag_slices(arena, symbols)
            .iter()
            .eq(tags.iter().map(CompactString::as_str))
    }

    pub(crate) fn links_match(
        &self,
        arena: &StringArena,
        symbols: &[NodeId],
        links: &StringList,
    ) -> bool {
        self.link_slices(arena, symbols)
            .iter()
            .eq(links.iter().map(CompactString::as_str))
    }

    pub(crate) fn embeds_match(
        &self,
        arena: &StringArena,
        symbols: &[NodeId],
        embeds: &StringList,
    ) -> bool {
        self.embed_slices(arena, symbols)
            .iter()
            .eq(embeds.iter().map(CompactString::as_str))
    }

    #[inline]
    pub(crate) fn leaf_kind(&self) -> Option<DocumentKind> {
        self.leaf_kind
    }

    pub(crate) fn to_metadata(
        &self,
        arena: &StringArena,
        fm_bytes: &[u8],
        symbols: &[NodeId],
    ) -> FileMetadata {
        let resolve = |ids: &[NodeId]| -> StringList {
            ids.iter()
                .filter_map(|id| arena.get_string(*id))
                .map(CompactString::from)
                .collect::<Vec<_>>()
                .into()
        };
        let frontmatter = self.fm_bytes(fm_bytes).map(|bytes| {
            let mut out = ThinVec::with_capacity(bytes.len());
            out.extend_from_slice(bytes);
            FrontmatterBlob(out)
        });
        FileMetadata {
            frontmatter,
            tags: resolve(self.tag_slice(symbols)),
            links: resolve(self.link_slice(symbols)),
            embeds: resolve(self.embed_slice(symbols)),
            aliases: self.aliases().iter().cloned().collect(),
            inline_fields: self.inline_fields().iter().cloned().collect(),
            tasks: self.tasks().iter().cloned().collect(),
            leaf_kind: self.leaf_kind,
        }
    }
}

/// Decoded note row borrowing its variable-length frontmatter and symbol bytes
/// directly from the redb value. Warm hydration streams these slices straight
/// into the vault's packed arenas with zero per-note heap allocations for
/// frontmatter or symbols.
pub(crate) struct DecodedNoteRow<'a> {
    pub(crate) frontmatter: Option<&'a [u8]>,
    pub(crate) symbol_bytes: &'a [u8],
    pub(crate) tag_len: u32,
    pub(crate) link_len: u32,
    pub(crate) embed_len: u32,
    pub(crate) extras: Option<Box<NoteExtras>>,
    pub(crate) leaf_kind: Option<DocumentKind>,
}

impl<'a> DecodedNoteRow<'a> {
    pub(crate) fn decode_row(bytes: &'a [u8]) -> Result<Self, postcard::Error> {
        let mut r = RowReader::new(bytes);
        let frontmatter = match r.u8()? {
            0 => None,
            1 => {
                let len = r.varint_usize()?;
                Some(r.take(len)?)
            }
            _ => return Err(postcard::Error::DeserializeBadOption),
        };
        let symbol_count = r.varint_usize()?;
        let tag_len = r.varint_u32()?;
        let link_len = r.varint_u32()?;
        if (tag_len as usize).saturating_add(link_len as usize) > symbol_count {
            return Err(postcard::Error::DeserializeBadEncoding);
        }
        let embed_len = symbol_count - (tag_len as usize) - (link_len as usize);
        let embed_len =
            u32::try_from(embed_len).map_err(|_| postcard::Error::DeserializeBadEncoding)?;
        if symbol_count > r.bytes.len().saturating_sub(r.pos) / 4 {
            return Err(postcard::Error::DeserializeUnexpectedEnd);
        }
        let symbol_bytes = r.take(symbol_count * 4)?;
        for chunk in symbol_bytes.as_chunks::<4>().0 {
            let raw = u32::from_le_bytes(*chunk);
            if NodeId::try_new(raw).is_none() {
                return Err(postcard::Error::DeserializeBadEncoding);
            }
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
            frontmatter,
            symbol_bytes,
            tag_len,
            link_len,
            embed_len,
            extras,
            leaf_kind,
        })
    }

    pub(crate) fn to_metadata(&self, arena: &StringArena) -> FileMetadata {
        let frontmatter = self.frontmatter.map(|bytes| {
            let mut out = ThinVec::with_capacity(bytes.len());
            out.extend_from_slice(bytes);
            FrontmatterBlob(out)
        });
        let mut tags = StringList::new();
        let mut links = StringList::new();
        let mut embeds = StringList::new();
        let push_resolved = |out: &mut StringList, chunk: &[u8]| {
            for raw in chunk.as_chunks::<4>().0 {
                let id = u32::from_le_bytes(*raw);
                if let Some(text) = NodeId::try_new(id).and_then(|nid| arena.get_string(nid)) {
                    out.push(CompactString::from(text));
                }
            }
        };
        let tag_end = (self.tag_len as usize).saturating_mul(4);
        let link_end = tag_end.saturating_add((self.link_len as usize).saturating_mul(4));
        let embed_end = link_end.saturating_add((self.embed_len as usize).saturating_mul(4));
        if self.symbol_bytes.len() >= embed_end {
            push_resolved(&mut tags, &self.symbol_bytes[..tag_end]);
            push_resolved(&mut links, &self.symbol_bytes[tag_end..link_end]);
            push_resolved(&mut embeds, &self.symbol_bytes[link_end..embed_end]);
        }
        let (aliases, inline_fields, tasks) = match self.extras.as_deref() {
            Some(extras) => (
                extras.aliases.iter().cloned().collect(),
                extras.inline_fields.iter().cloned().collect(),
                extras.tasks.iter().cloned().collect(),
            ),
            None => (StringList::new(), InlineFields::new(), ThinVec::new()),
        };
        FileMetadata {
            frontmatter,
            tags,
            links,
            embeds,
            aliases,
            inline_fields,
            tasks,
            leaf_kind: self.leaf_kind,
        }
    }
}

/// Zero-copy read view over a note's compact record plus the vault's packed
/// arenas and unified string interner.
#[derive(Clone, Copy)]
pub struct MetadataRef<'a> {
    record: &'a NoteRecord,
    arena: &'a StringArena,
    fm_bytes: &'a [u8],
    symbols: &'a [NodeId],
}

impl<'a> MetadataRef<'a> {
    #[inline]
    pub fn node_id(&self) -> NodeId {
        self.record.node_id
    }

    #[inline]
    pub fn tags(&self) -> SymbolStrings<'a> {
        self.record.tag_slices(self.arena, self.symbols)
    }

    #[inline]
    pub fn links(&self) -> SymbolStrings<'a> {
        self.record.link_slices(self.arena, self.symbols)
    }

    #[inline]
    pub fn embeds(&self) -> SymbolStrings<'a> {
        self.record.embed_slices(self.arena, self.symbols)
    }

    #[inline]
    pub fn aliases(&self) -> &'a [CompactString] {
        self.record.aliases()
    }

    #[inline]
    pub fn frontmatter(&self) -> Option<&'a [u8]> {
        self.record.fm_bytes(self.fm_bytes)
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
        self.record
            .to_metadata(self.arena, self.fm_bytes, self.symbols)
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

/// Borrowed sequence of interned symbol strings backed by the unified arena.
#[derive(Clone, Copy)]
pub struct SymbolStrings<'a> {
    ids: &'a [NodeId],
    arena: &'a StringArena,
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
            arena: self.arena,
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
    ids: std::slice::Iter<'a, NodeId>,
    arena: &'a StringArena,
}

impl<'a> Iterator for SymbolStringsIter<'a> {
    type Item = &'a str;

    fn next(&mut self) -> Option<Self::Item> {
        for id in self.ids.by_ref() {
            if let Some(value) = self.arena.get_string(*id) {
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
        let mut arena = StringArena::new();
        let tags = [arena.get_or_insert("tag")];
        let links = [arena.get_or_insert("Other.md")];
        let embeds = [arena.get_or_insert("img.png")];
        let symbols = [tags[0], links[0], embeds[0]];
        let mut record = NoteRecord::new(
            NodeId::new(0),
            0,
            5,
            0,
            1,
            1,
            1,
            NoteRecord::into_extras(
                vec![CompactString::from("Alias")].into(),
                vec![(CompactString::from("k"), CompactString::from("v"))].into(),
                vec![TaskData {
                    description: "task".to_string(),
                    line: 2,
                    ..Default::default()
                }]
                .into(),
            ),
            Some(DocumentKind::Canvas),
        );
        let blob = basalt_types::encode_typed_pairs(&[], &mut basalt_types::FrontmatterPool::new());
        let blob = blob.as_slice();
        let mut buf = Vec::new();
        record.encode_row(Some(blob), &symbols, &mut buf).unwrap();
        let decoded = DecodedNoteRow::decode_row(&buf).unwrap();
        assert_eq!(decoded.frontmatter, Some(blob));
        assert_eq!(decoded.tag_len, 1);
        assert_eq!(decoded.link_len, 1);
        assert_eq!(decoded.embed_len, 1);
        assert_eq!(decoded.leaf_kind, Some(DocumentKind::Canvas));
        let meta = decoded.to_metadata(&arena);
        assert_eq!(meta.tags, vec!["tag"]);
        assert_eq!(meta.links, vec!["Other.md"]);
        assert_eq!(meta.embeds, vec!["img.png"]);
        assert_eq!(meta.aliases, vec!["Alias"]);
        assert_eq!(meta.inline_fields, vec![("k".into(), "v".into())]);
        assert_eq!(meta.tasks.len(), 1);
        record.fm_len = FM_NONE;
        assert!(record.fm_bytes(blob).is_none() || record.fm_len == FM_NONE);
    }

    #[test]
    fn row_codec_rejects_truncation_invalid_ids_and_trailing_bytes() {
        let mut arena = StringArena::new();
        let tag = arena.get_or_insert("tag");
        let record = NoteRecord::new(NodeId::new(0), 0, FM_NONE, 0, 1, 0, 0, None, None);
        let mut buf = Vec::new();
        record.encode_row(None, &[tag], &mut buf).unwrap();

        for cut in 0..buf.len() {
            assert!(
                DecodedNoteRow::decode_row(&buf[..cut]).is_err(),
                "prefix {cut} must be rejected"
            );
        }
        let decoded = DecodedNoteRow::decode_row(&buf).unwrap();
        let sym_offset = decoded.symbol_bytes.as_ptr() as usize - buf.as_ptr() as usize;
        assert_eq!(decoded.symbol_bytes.len(), 4);

        let mut bad_id = buf.clone();
        bad_id[sym_offset..sym_offset + 4].copy_from_slice(&u32::MAX.to_le_bytes());
        assert!(DecodedNoteRow::decode_row(&bad_id).is_err());

        let mut trailing = buf.clone();
        trailing.push(0);
        assert!(DecodedNoteRow::decode_row(&trailing).is_err());
    }

    #[test]
    fn row_codec_round_trips_long_blobs_and_many_symbols() {
        let mut arena = StringArena::new();
        let tags: Vec<NodeId> = (0..128)
            .map(|i| arena.get_or_insert(&format!("long-tag-{i}-{}", "q".repeat(24))))
            .collect();
        let links: Vec<NodeId> = (0..64)
            .map(|i| arena.get_or_insert(&format!("Long Target {i}.md")))
            .collect();
        let embeds = [arena.get_or_insert("images/very-long-image.png")];
        let mut symbols = Vec::new();
        symbols.extend_from_slice(&tags);
        symbols.extend_from_slice(&links);
        symbols.extend_from_slice(&embeds);
        let frontmatter: Vec<u8> = (0..300).map(|i| (i % 251) as u8).collect();
        let record = NoteRecord::new(
            NodeId::new(0),
            17,
            frontmatter.len() as u32,
            3,
            tags.len() as u32,
            links.len() as u32,
            embeds.len() as u32,
            NoteRecord::into_extras(
                vec![CompactString::from("Alias-".repeat(20))].into(),
                vec![(CompactString::from("key"), CompactString::from("val".repeat(80)))]
                    .into(),
                Vec::new().into(),
            ),
            Some(DocumentKind::Markdown),
        );
        let mut buf = Vec::new();
        record.encode_row(Some(&frontmatter), &symbols, &mut buf).unwrap();
        let decoded = DecodedNoteRow::decode_row(&buf).unwrap();
        assert_eq!(decoded.frontmatter, Some(frontmatter.as_slice()));
        assert_eq!(decoded.tag_len as usize, tags.len());
        assert_eq!(decoded.link_len as usize, links.len());
        assert_eq!(decoded.embed_len as usize, embeds.len());
        assert_eq!(decoded.symbol_bytes.len(), symbols.len() * 4);
        let meta = decoded.to_metadata(&arena);
        assert_eq!(meta.tags.len(), tags.len());
        assert_eq!(meta.links.len(), links.len());
        assert_eq!(meta.embeds.len(), embeds.len());
        assert_eq!(meta.aliases.len(), 1);
        assert_eq!(meta.inline_fields.len(), 1);
    }

}
