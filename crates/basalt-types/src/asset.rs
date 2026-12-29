//! Asset domain model: a non-document file in the vault and its classification.
//!
//! Pure data — classification (`infer_file_type`), attachment placement policy,
//! and content hashing stay in `basalt-vault`, because they encode the engine's
//! rules rather than the shape of the data (§12.9).

use std::borrow::{Borrow, Cow};
use std::ffi::OsStr;
use std::fmt;
use std::hash::{Hash, Hasher};
use std::num::NonZeroU32;
use std::ops::Deref;
use std::path::Path;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::ThinVec;

/// Classification of non-markdown file types by extension.
///
/// Serializes as `snake_case` (`"image"`, `"video"`, …) — that derive is the
/// single source of the wire spelling, so there is no hand-written `as_str`.
#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq, Hash, ts_rs::TS)]
#[serde(rename_all = "snake_case")]
pub enum FileType {
    Image,
    Video,
    Audio,
    Document,
    Other,
}

/// Owned UTF-8 string with an 8-byte pointer-only header (`ThinVec<u8>` stores
/// its length beside the allocation, unlike `Box<str>`'s fat pointer).
#[derive(Clone, Default)]
pub struct ThinStr(ThinVec<u8>);

impl ThinStr {
    #[inline]
    #[must_use]
    pub fn as_str(&self) -> &str {
        // SAFETY: `ThinStr` is only ever constructed from `&str`/`String`
        // bytes and its inner buffer is never exposed for mutation.
        unsafe { std::str::from_utf8_unchecked(self.0.as_slice()) }
    }
}

impl From<&str> for ThinStr {
    fn from(value: &str) -> Self {
        let mut bytes = ThinVec::with_capacity(value.len());
        bytes.extend_from_slice(value.as_bytes());
        Self(bytes)
    }
}

impl From<String> for ThinStr {
    fn from(value: String) -> Self {
        Self::from(value.as_str())
    }
}

impl From<ThinStr> for String {
    fn from(value: ThinStr) -> Self {
        value.as_str().to_owned()
    }
}

impl Deref for ThinStr {
    type Target = str;

    #[inline]
    fn deref(&self) -> &Self::Target {
        self.as_str()
    }
}

impl AsRef<str> for ThinStr {
    #[inline]
    fn as_ref(&self) -> &str {
        self.as_str()
    }
}

impl AsRef<Path> for ThinStr {
    #[inline]
    fn as_ref(&self) -> &Path {
        Path::new(self.as_str())
    }
}

impl AsRef<OsStr> for ThinStr {
    #[inline]
    fn as_ref(&self) -> &OsStr {
        OsStr::new(self.as_str())
    }
}

impl Borrow<str> for ThinStr {
    #[inline]
    fn borrow(&self) -> &str {
        self.as_str()
    }
}

impl fmt::Display for ThinStr {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

impl fmt::Debug for ThinStr {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        fmt::Debug::fmt(self.as_str(), f)
    }
}

impl PartialEq for ThinStr {
    #[inline]
    fn eq(&self, other: &Self) -> bool {
        self.as_str() == other.as_str()
    }
}

impl Eq for ThinStr {}

impl PartialOrd for ThinStr {
    #[inline]
    fn partial_cmp(&self, other: &Self) -> Option<std::cmp::Ordering> {
        Some(self.cmp(other))
    }
}

impl Ord for ThinStr {
    #[inline]
    fn cmp(&self, other: &Self) -> std::cmp::Ordering {
        self.as_str().cmp(other.as_str())
    }
}

impl Hash for ThinStr {
    #[inline]
    fn hash<H: Hasher>(&self, state: &mut H) {
        self.as_str().hash(state);
    }
}

impl PartialEq<str> for ThinStr {
    #[inline]
    fn eq(&self, other: &str) -> bool {
        self.as_str() == other
    }
}

impl PartialEq<&str> for ThinStr {
    #[inline]
    fn eq(&self, other: &&str) -> bool {
        self.as_str() == *other
    }
}

impl PartialEq<String> for ThinStr {
    #[inline]
    fn eq(&self, other: &String) -> bool {
        self.as_str() == other.as_str()
    }
}

impl PartialEq<ThinStr> for str {
    #[inline]
    fn eq(&self, other: &ThinStr) -> bool {
        self == other.as_str()
    }
}

impl PartialEq<ThinStr> for &str {
    #[inline]
    fn eq(&self, other: &ThinStr) -> bool {
        *self == other.as_str()
    }
}

impl PartialEq<ThinStr> for String {
    #[inline]
    fn eq(&self, other: &ThinStr) -> bool {
        self.as_str() == other.as_str()
    }
}

/// Hex-encode a 16-byte MD5 digest.
#[must_use]
pub fn content_hash_to_hex(hash: &[u8; 16]) -> String {
    let mut buf = [0u8; 32];
    write_hex(hash, &mut buf);
    std::str::from_utf8(&buf)
        .expect("hex digits are ASCII")
        .to_owned()
}

/// Parse a 32-character MD5 hex digest.
#[must_use]
pub fn content_hash_from_hex(hex: &str) -> Option<[u8; 16]> {
    let bytes = hex.as_bytes();
    if bytes.len() != 32 {
        return None;
    }
    let mut out = [0u8; 16];
    for (i, pair) in bytes.as_chunks::<2>().0.iter().enumerate() {
        let hi = hex_nibble(pair[0])?;
        let lo = hex_nibble(pair[1])?;
        out[i] = (hi << 4) | lo;
    }
    Some(out)
}

fn hex_nibble(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

fn write_hex(hash: &[u8; 16], out: &mut [u8; 32]) {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    for (i, byte) in hash.iter().enumerate() {
        out[i * 2] = HEX[(byte >> 4) as usize];
        out[i * 2 + 1] = HEX[(byte & 0x0f) as usize];
    }
}

/// Metadata for a single non-markdown file in the vault.
///
/// `file_name` is derived from `path`; serde and the generated TypeScript keep
/// the historical field-for-field wire shape.
#[derive(Debug, Clone, PartialEq)]
pub struct AssetInfo {
    /// Canonical vault-relative path, e.g. `"assets/image.png"`.
    pub path: ThinStr,
    /// Classification by extension.
    pub file_type: FileType,
    /// MIME type derived from extension.
    pub mime_type: Cow<'static, str>,
    /// File size in bytes.
    pub size_bytes: u64,
    /// MD5 content hash for duplicate detection.
    pub content_hash: Option<[u8; 16]>,
    /// Image/video width in pixels (None until lazily computed).
    pub width: Option<NonZeroU32>,
    /// Image/video height in pixels (None until lazily computed).
    pub height: Option<NonZeroU32>,
    /// Vault-relative paths of notes that `![[...]]` this asset.
    pub embeds_by: ThinVec<String>,
    /// Vault-relative paths of notes that `[[...]]` this asset (via wikilink, not embed).
    pub linked_by: ThinVec<String>,
}

impl AssetInfo {
    /// Filename component derived from `path`, e.g. `"image.png"`.
    #[must_use]
    pub fn file_name(&self) -> &str {
        let path = self.path.as_str();
        path.rsplit(['/', '\\']).next().unwrap_or(path)
    }

    /// MIME type as a string slice.
    #[must_use]
    pub fn mime_type(&self) -> &str {
        &self.mime_type
    }

    /// Lowercase hex MD5 digest, or `None` when the asset is not hashed yet.
    #[must_use]
    pub fn content_hash_hex(&self) -> Option<String> {
        self.content_hash.as_ref().map(content_hash_to_hex)
    }

    /// Hex MD5 digest, or `""` when the asset is not hashed yet.
    #[must_use]
    pub fn content_hash_hex_or_empty(&self) -> String {
        self.content_hash_hex().unwrap_or_default()
    }

    /// Width as a plain `u32`, matching the wire/TS contract.
    #[must_use]
    pub fn width_u32(&self) -> Option<u32> {
        self.width.map(NonZeroU32::get)
    }

    /// Height as a plain `u32`, matching the wire/TS contract.
    #[must_use]
    pub fn height_u32(&self) -> Option<u32> {
        self.height.map(NonZeroU32::get)
    }
}

struct HexHashRef<'a>(&'a Option<[u8; 16]>);

impl Serialize for HexHashRef<'_> {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self.0 {
            None => serializer.serialize_str(""),
            Some(hash) => {
                let mut buf = [0u8; 32];
                write_hex(hash, &mut buf);
                let hex = std::str::from_utf8(&buf).expect("hex digits are ASCII");
                serializer.serialize_str(hex)
            }
        }
    }
}

impl Serialize for AssetInfo {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        #[derive(Serialize)]
        struct AssetInfoRef<'a> {
            path: &'a str,
            file_name: &'a str,
            file_type: FileType,
            mime_type: &'a str,
            size_bytes: u64,
            content_hash: HexHashRef<'a>,
            width: Option<u32>,
            height: Option<u32>,
            embeds_by: &'a ThinVec<String>,
            linked_by: &'a ThinVec<String>,
        }

        AssetInfoRef {
            path: self.path.as_str(),
            file_name: self.file_name(),
            file_type: self.file_type,
            mime_type: self.mime_type(),
            size_bytes: self.size_bytes,
            content_hash: HexHashRef(&self.content_hash),
            width: self.width_u32(),
            height: self.height_u32(),
            embeds_by: &self.embeds_by,
            linked_by: &self.linked_by,
        }
        .serialize(serializer)
    }
}

#[derive(Deserialize)]
struct AssetInfoOwned {
    path: String,
    file_name: String,
    file_type: FileType,
    mime_type: String,
    size_bytes: u64,
    content_hash: String,
    width: Option<u32>,
    height: Option<u32>,
    embeds_by: Vec<String>,
    linked_by: Vec<String>,
}

impl<'de> Deserialize<'de> for AssetInfo {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let wire = AssetInfoOwned::deserialize(deserializer)?;
        let _ = wire.file_name;
        let content_hash = if wire.content_hash.is_empty() {
            None
        } else {
            Some(content_hash_from_hex(&wire.content_hash).ok_or_else(|| {
                serde::de::Error::custom("content_hash must be a 32-character hex MD5 digest")
            })?)
        };
        Ok(Self {
            path: ThinStr::from(wire.path),
            file_type: wire.file_type,
            mime_type: Cow::Owned(wire.mime_type),
            size_bytes: wire.size_bytes,
            content_hash,
            width: wire.width.and_then(NonZeroU32::new),
            height: wire.height.and_then(NonZeroU32::new),
            embeds_by: wire.embeds_by.into_iter().collect(),
            linked_by: wire.linked_by.into_iter().collect(),
        })
    }
}

// TypeScript-shape twin of `AssetInfo` so ts-rs output stays byte-identical.
/// Metadata for a single non-markdown file in the vault.
#[allow(dead_code)]
#[derive(TS)]
struct AssetInfoTs {
    /// Canonical vault-relative path, e.g. `"assets/image.png"`.
    path: String,
    /// Filename component, e.g. `"image.png"`.
    file_name: String,
    /// Classification by extension.
    file_type: FileType,
    /// MIME type derived from extension.
    mime_type: String,
    /// File size in bytes.
    #[ts(type = "number")]
    size_bytes: u64,
    /// MD5 content hash for duplicate detection.
    content_hash: String,
    /// Image/video width in pixels (None until lazily computed).
    width: Option<u32>,
    /// Image/video height in pixels (None until lazily computed).
    height: Option<u32>,
    /// Vault-relative paths of notes that `![[...]]` this asset.
    embeds_by: Vec<String>,
    /// Vault-relative paths of notes that `[[...]]` this asset (via wikilink, not embed).
    linked_by: Vec<String>,
}

impl TS for AssetInfo {
    type WithoutGenerics = Self;

    const DOCS: Option<&'static str> = <AssetInfoTs as TS>::DOCS;

    fn ident() -> String {
        "AssetInfo".to_owned()
    }

    fn name() -> String {
        "AssetInfo".to_owned()
    }

    fn decl() -> String {
        format!("type {} = {};", Self::name(), Self::inline())
    }

    fn decl_concrete() -> String {
        Self::decl()
    }

    fn inline() -> String {
        <AssetInfoTs as TS>::inline()
    }

    fn inline_flattened() -> String {
        <AssetInfoTs as TS>::inline_flattened()
    }

    fn output_path() -> Option<&'static std::path::Path> {
        Some(std::path::Path::new("AssetInfo.ts"))
    }

    fn visit_dependencies(v: &mut impl ts_rs::TypeVisitor)
    where
        Self: 'static,
    {
        <AssetInfoTs as TS>::visit_dependencies(v);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const HASH_HEX: &str = "0123456789abcdef0123456789abcdef";

    fn sample() -> AssetInfo {
        AssetInfo {
            path: "assets/photo.png".into(),
            file_type: FileType::Image,
            mime_type: Cow::Borrowed("image/png"),
            size_bytes: 42,
            content_hash: content_hash_from_hex(HASH_HEX),
            width: NonZeroU32::new(640),
            height: NonZeroU32::new(480),
            embeds_by: ["notes/a.md".to_string()].into_iter().collect(),
            linked_by: ThinVec::new(),
        }
    }

    #[test]
    fn asset_info_stays_within_compact_budget() {
        assert!(
            std::mem::size_of::<AssetInfo>() <= 88,
            "AssetInfo is {} bytes",
            std::mem::size_of::<AssetInfo>()
        );
    }

    #[test]
    fn wire_shape_matches_historical_field_names_and_values() {
        let info = sample();
        assert_eq!(info.file_name(), "photo.png");
        assert_eq!(info.content_hash_hex().as_deref(), Some(HASH_HEX));
        let json = serde_json::to_value(&info).unwrap();
        assert_eq!(
            json,
            serde_json::json!({
                "path": "assets/photo.png",
                "file_name": "photo.png",
                "file_type": "image",
                "mime_type": "image/png",
                "size_bytes": 42,
                "content_hash": HASH_HEX,
                "width": 640,
                "height": 480,
                "embeds_by": ["notes/a.md"],
                "linked_by": [],
            })
        );
        let decoded: AssetInfo = serde_json::from_value(json).unwrap();
        assert_eq!(decoded, info);
    }

    #[test]
    fn bincode_layout_matches_historical_struct() {
        #[derive(Serialize, Deserialize)]
        struct HistoricalAssetInfo {
            path: String,
            file_name: String,
            file_type: FileType,
            mime_type: String,
            size_bytes: u64,
            content_hash: String,
            width: Option<u32>,
            height: Option<u32>,
            embeds_by: Vec<String>,
            linked_by: Vec<String>,
        }

        let info = sample();
        let historical = HistoricalAssetInfo {
            path: "assets/photo.png".to_string(),
            file_name: "photo.png".to_string(),
            file_type: FileType::Image,
            mime_type: "image/png".to_string(),
            size_bytes: 42,
            content_hash: HASH_HEX.to_string(),
            width: Some(640),
            height: Some(480),
            embeds_by: vec!["notes/a.md".to_string()],
            linked_by: vec![],
        };
        let old_bytes = bincode::serialize(&historical).unwrap();
        let new_bytes = bincode::serialize(&info).unwrap();
        assert_eq!(new_bytes, old_bytes);
        let decoded: AssetInfo = bincode::deserialize(&old_bytes).unwrap();
        assert_eq!(decoded, info);
    }
}
