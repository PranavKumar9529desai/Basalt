use std::path::Path;

use basalt_types::LeafKind;

use super::types::{FlatTreeNode, NodeKind};

/// Compact binary serialization for the flat vault tree (ADR-038 Tier 1).
///
/// Encodes 25k nodes in ~550 KB instead of 8 MB JSON, bypassing JSON parsing
/// and IPC string overhead on the webview thread.
pub fn encode_flat_tree_binary(tree: &[FlatTreeNode]) -> Vec<u8> {
    let mut buf = Vec::with_capacity(12 + tree.len() * 32);
    buf.extend_from_slice(b"BTRE");
    buf.extend_from_slice(&3u32.to_le_bytes());
    buf.extend_from_slice(&(tree.len() as u32).to_le_bytes());

    for node in tree {
        let is_folder = node.kind == NodeKind::Folder;
        let (leaf_tag, custom_name) = match &node.leaf_kind {
            None => (0u8, None),
            Some(LeafKind::Markdown) => (1u8, None),
            Some(LeafKind::Drawing) => (2u8, None),
            Some(LeafKind::Canvas) => (3u8, None),
            Some(LeafKind::Kanban) => (4u8, None),
            Some(LeafKind::Calendar) => (5u8, None),
            Some(LeafKind::Custom(s)) => (6u8, Some(s.as_str())),
        };
        let flags = (if is_folder { 1u8 } else { 0u8 }) | (leaf_tag << 1);
        buf.push(flags);
        buf.extend_from_slice(&(node.depth as u16).to_le_bytes());
        buf.extend_from_slice(&node.child_count.to_le_bytes());
        buf.extend_from_slice(&(node.mtime.unwrap_or(0) as u32).to_le_bytes());
        buf.extend_from_slice(&(node.ctime.unwrap_or(0) as u32).to_le_bytes());
        let path_bytes = node.path.as_bytes();
        buf.extend_from_slice(&(path_bytes.len() as u16).to_le_bytes());
        buf.extend_from_slice(path_bytes);
        if let Some(custom) = custom_name {
            let c_bytes = custom.as_bytes();
            buf.extend_from_slice(&(c_bytes.len() as u16).to_le_bytes());
            buf.extend_from_slice(c_bytes);
        }
    }
    buf
}

pub fn decode_flat_tree_binary(buf: &[u8]) -> Option<Vec<FlatTreeNode>> {
    if buf.len() < 12 || &buf[0..4] != b"BTRE" {
        return None;
    }
    let version = u32::from_le_bytes(buf[4..8].try_into().ok()?);
    if version != 3 {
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

        let (mtime, ctime) = if version == 3 {
            if offset + 8 > buf.len() {
                return None;
            }
            let m = u32::from_le_bytes(buf[offset..offset + 4].try_into().ok()?);
            offset += 4;
            let c = u32::from_le_bytes(buf[offset..offset + 4].try_into().ok()?);
            offset += 4;
            (
                if m > 0 { Some(m as u64) } else { None },
                if c > 0 { Some(c as u64) } else { None },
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
            1 => Some(LeafKind::Markdown),
            2 => Some(LeafKind::Drawing),
            3 => Some(LeafKind::Canvas),
            4 => Some(LeafKind::Kanban),
            5 => Some(LeafKind::Calendar),
            6 => {
                if offset + 2 > buf.len() {
                    return None;
                }
                let custom_len =
                    u16::from_le_bytes(buf[offset..offset + 2].try_into().ok()?) as usize;
                offset += 2;
                if offset + custom_len > buf.len() {
                    return None;
                }
                let custom = std::str::from_utf8(&buf[offset..offset + custom_len])
                    .ok()?
                    .to_string();
                offset += custom_len;
                Some(LeafKind::Custom(custom))
            }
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
    }

    Some(nodes)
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
                leaf_kind: Some(LeafKind::Markdown),
                mtime: Some(1700000100),
                ctime: Some(1690000100),
            },
            FlatTreeNode {
                name: "board.canvas".to_string(),
                path: "board.canvas".to_string(),
                kind: NodeKind::File,
                depth: 0,
                child_count: 0,
                leaf_kind: Some(LeafKind::Canvas),
                mtime: None,
                ctime: None,
            },
        ];

        let bytes = encode_flat_tree_binary(&original);
        assert_eq!(&bytes[0..4], b"BTRE");
        assert_eq!(u32::from_le_bytes(bytes[4..8].try_into().unwrap()), 3);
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
