use crate::leaf_kind::DocumentKind;
use serde::{Deserialize, Serialize};

/// Bytes read to decide text vs binary. One open + one read, never a full read.
pub const SNIFF_BYTES: usize = 8192;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "lowercase")]
pub enum ContentKind {
    Text,
    Binary,
}

/// What the backend knows about one vault path.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct EntryFacts {
    /// Content-derived document surface. `None` means "no document surface".
    pub document: Option<DocumentKind>,
    pub content: ContentKind,
}

/// Binary when a NUL byte appears in the prefix, or the prefix is not valid
/// UTF-8 after trimming up to 3 trailing bytes (a multi-byte char split by the cap).
pub fn sniff_content(bytes: &[u8]) -> ContentKind {
    let prefix = &bytes[..bytes.len().min(SNIFF_BYTES)];
    if prefix.contains(&0) {
        return ContentKind::Binary;
    }
    for trim in 0..=3.min(prefix.len()) {
        let slice = &prefix[..prefix.len() - trim];
        if std::str::from_utf8(slice).is_ok() {
            return ContentKind::Text;
        }
    }
    ContentKind::Binary
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ascii_is_text() {
        assert_eq!(sniff_content(b"# hello\n"), ContentKind::Text);
    }

    #[test]
    fn empty_is_text() {
        assert_eq!(sniff_content(b""), ContentKind::Text);
    }

    #[test]
    fn png_magic_is_binary() {
        assert_eq!(
            sniff_content(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR"),
            ContentKind::Binary
        );
    }

    #[test]
    fn multibyte_char_split_at_cap_is_text() {
        let mut bytes = vec![b'a'; SNIFF_BYTES - 2];
        bytes.extend_from_slice("😀".as_bytes()); // 4 bytes, crosses the cap
        assert_eq!(sniff_content(&bytes), ContentKind::Text);
    }

    #[test]
    fn invalid_utf8_block_is_binary() {
        assert_eq!(sniff_content(&[0xFF; SNIFF_BYTES]), ContentKind::Binary);
    }
}
