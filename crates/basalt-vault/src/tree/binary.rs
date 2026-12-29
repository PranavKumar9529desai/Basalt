use std::path::Path;

use basalt_types::link_key::{link_keys_into, LinkKey, LinkRank};
use basalt_types::DocumentKind;

use super::types::{FlatTreeNode, NodeKind};

/// Format version. v4 appended each node's link-key table (see
/// [`basalt_types::link_key`]) so the renderer resolves links by map lookup
/// instead of re-deriving extension rules in TypeScript.
const TREE_VERSION: u32 = 4;

/// Compact binary serialization for the flat vault tree (ADR-038 Tier 1).
///
/// Encodes 25k nodes in ~550 KB instead of 8 MB JSON, bypassing JSON parsing
/// and IPC string overhead on the webview thread. v4 also carries every
/// wikilink spelling each node answers to, ranked — the renderer's only link
/// resolution rule.
pub fn encode_flat_tree_binary(tree: &[FlatTreeNode]) -> Vec<u8> {
    let mut buf = Vec::with_capacity(12 + tree.len() * 64);
    buf.extend_from_slice(b"BTRE");
    buf.extend_from_slice(&TREE_VERSION.to_le_bytes());
    buf.extend_from_slice(&(tree.len() as u32).to_le_bytes());

    let mut scratch: Vec<LinkKey> = Vec::with_capacity(8);
    for node in tree {
        let is_folder = node.kind == NodeKind::Folder;
        let leaf_tag = match node.leaf_kind {
            None => 0u8,
            Some(DocumentKind::Markdown) => 1u8,
            Some(DocumentKind::Drawing) => 2u8,
            Some(DocumentKind::Canvas) => 3u8,
            Some(DocumentKind::Kanban) => 4u8,
            Some(DocumentKind::Calendar) => 5u8,
        };
        let flags = (if is_folder { 1u8 } else { 0u8 }) | (leaf_tag << 1);
        buf.push(flags);
        buf.extend_from_slice(&(node.depth as u16).to_le_bytes());
        buf.extend_from_slice(&node.child_count.to_le_bytes());
        buf.extend_from_slice(&node.mtime.unwrap_or(0).to_le_bytes());
        buf.extend_from_slice(&node.ctime.unwrap_or(0).to_le_bytes());
        let path_bytes = node.path.as_bytes();
        buf.extend_from_slice(&(path_bytes.len() as u16).to_le_bytes());
        buf.extend_from_slice(path_bytes);

        link_keys_into(&node.path, is_folder, &mut scratch);
        buf.push(scratch.len() as u8);
        for key in &scratch {
            buf.push(key.rank.as_wire());
            let key_bytes = key.key.as_bytes();
            buf.extend_from_slice(&(key_bytes.len() as u16).to_le_bytes());
            buf.extend_from_slice(key_bytes);
        }
    }
    buf
}

pub fn decode_flat_tree_binary(buf: &[u8]) -> Option<Vec<FlatTreeNode>> {
    if buf.len() < 12 || &buf[0..4] != b"BTRE" {
        return None;
    }
    let version = u32::from_le_bytes(buf[4..8].try_into().ok()?);
    if version != 3 && version != TREE_VERSION {
        return None;
    }
    let count = u32::from_le_bytes(buf[8..12].try_into().ok()?) as usize;
    let mut offset = 12;
    let mut nodes = Vec::with_capacity(count);
    for _ in 0..count {
        if offset >= buf.len() {
            return None;
        }
        let flags = buf[offset];
        offset += 1;
        let is_folder = (flags & 1) != 0;
        let leaf_tag = flags >> 1;

        if offset + 6 > buf.len() {
            return None;
        }
        let depth = u16::from_le_bytes(buf[offset..offset + 2].try_into().ok()?) as u32;
        offset += 2;
        let child_count = u32::from_le_bytes(buf[offset..offset + 4].try_into().ok()?);
        offset += 4;

        let (mtime, ctime) = if version >= 3 {
            if offset + 8 > buf.len() {
                return None;
            }
            let m = u32::from_le_bytes(buf[offset..offset + 4].try_into().ok()?);
            offset += 4;
            let c = u32::from_le_bytes(buf[offset..offset + 4].try_into().ok()?);
            offset += 4;
            (
                if m > 0 { Some(m) } else { None },
                if c > 0 { Some(c) } else { None },
            )
        } else {
            (None, None)
        };
        if offset + 2 > buf.len() {
            return None;
        }
        let path_len = u16::from_le_bytes(buf[offset..offset + 2].try_into().ok()?) as usize;
        offset += 2;
        if offset + path_len > buf.len() {
            return None;
        }
        let path = std::str::from_utf8(&buf[offset..offset + path_len])
            .ok()?
            .to_string();
        offset += path_len;

        let leaf_kind = match leaf_tag {
            0 => None,
            1 => Some(DocumentKind::Markdown),
            2 => Some(DocumentKind::Drawing),
            3 => Some(DocumentKind::Canvas),
            4 => Some(DocumentKind::Kanban),
            5 => Some(DocumentKind::Calendar),
            _ => None,
        };

        let name = Path::new(&path)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(&path)
            .to_string();

        nodes.push(FlatTreeNode {
            name,
            path,
            kind: if is_folder {
                NodeKind::Folder
            } else {
                NodeKind::File
            },
            depth,
            child_count,
            leaf_kind,
            mtime,
            ctime,
        });

        if version >= TREE_VERSION {
            offset = skip_link_keys(buf, offset)?;
        }
    }

    Some(nodes)
}

/// Advance past a node's encoded link-key table, validating its shape.
fn skip_link_keys(buf: &[u8], mut offset: usize) -> Option<usize> {
    let count = *buf.get(offset)? as usize;
    offset += 1;
    for _ in 0..count {
        // Any rank the enum knows is valid; the wire tag is the whole contract.
        LinkRank::from_wire(*buf.get(offset)?)?;
        offset += 1;
        let len = u16::from_le_bytes(buf.get(offset..offset + 2)?.try_into().ok()?) as usize;
        offset += 2;
        let key = std::str::from_utf8(buf.get(offset..offset + len)?).ok()?;
        debug_assert!(!key.is_empty());
        offset += len;
    }
    Some(offset)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_binary_roundtrip() {
        let original = vec![
            FlatTreeNode {
                name: "folder".to_string(),
                path: "folder".to_string(),
                kind: NodeKind::Folder,
                depth: 0,
                child_count: 1,
                leaf_kind: None,
                mtime: Some(1700000000),
                ctime: Some(1690000000),
            },
            FlatTreeNode {
                name: "sub.md".to_string(),
                path: "folder/sub.md".to_string(),
                kind: NodeKind::File,
                depth: 1,
                child_count: 0,
                leaf_kind: Some(DocumentKind::Markdown),
                mtime: Some(1700000100),
                ctime: Some(1690000100),
            },
            FlatTreeNode {
                name: "board.canvas".to_string(),
                path: "board.canvas".to_string(),
                kind: NodeKind::File,
                depth: 0,
                child_count: 0,
                leaf_kind: Some(DocumentKind::Canvas),
                mtime: None,
                ctime: None,
            },
        ];

        let bytes = encode_flat_tree_binary(&original);
        assert_eq!(&bytes[0..4], b"BTRE");
        assert_eq!(u32::from_le_bytes(bytes[4..8].try_into().unwrap()), 4);
        let decoded = decode_flat_tree_binary(&bytes).expect("decode failed");
        assert_eq!(decoded.len(), original.len());
        for (a, b) in original.iter().zip(decoded.iter()) {
            assert_eq!(a.name, b.name);
            assert_eq!(a.path, b.path);
            assert_eq!(a.kind, b.kind);
            assert_eq!(a.depth, b.depth);
            assert_eq!(a.child_count, b.child_count);
            assert_eq!(a.leaf_kind, b.leaf_kind);
            assert_eq!(a.mtime, b.mtime);
            assert_eq!(a.ctime, b.ctime);
        }
    }
}
