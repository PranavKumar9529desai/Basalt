use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::Path;

use crate::vault::Vault;
use basalt_types::{is_searchable_path, mtime_secs};

/// Magic 4-byte header identifying a Basalt binary cache.
pub const CACHE_MAGIC: &[u8; 4] = b"BSLT";

/// Current cache format version. Bump this whenever the serialized layout
/// changes in a breaking way so old caches are automatically discarded.
/// v4: `LeafKind` is a plain string on the wire (was untagged enum, which
/// bincode could never deserialize — every v3 load failed). Old v3 files
/// are rejected at the header, never fed to the deserializer.
/// v5: `prepare_note_batch` no longer downgrades `.md` drawings/boards to
/// `Markdown` — v4 caches carry poisoned `leaf_kind` values that unchanged
/// mtimes would never reindex.
/// v6: `.ics` paths are notes (`Custom("calendar")`) — v5 caches omit them
/// or carry them as assets.
/// v7: `.ics` paths are assets again; `.md` calendar notes carry `Calendar` kind.
pub const CACHE_VERSION: u32 = 7;

#[derive(Debug, thiserror::Error)]
pub enum CacheError {
    #[error("failed to create cache directory: {0}")]
    CreateDir(std::io::Error),
    #[error("failed to serialize vault cache: {0}")]
    Serialize(bincode::Error),
    #[error("failed to write cache file: {0}")]
    WriteFile(std::io::Error),
    #[error("failed to rename temp cache file: {0}")]
    Rename(std::io::Error),
}

#[derive(Serialize, Deserialize)]
pub struct VaultCache {
    /// Format version — used to detect stale / incompatible caches.
    pub version: u32,

    /// Absolute path of the vault this cache belongs to.
    pub vault_path: String,

    /// Last-modified time (seconds since UNIX epoch) for every indexed file.
    /// Used to decide which files need re-parsing on the next startup.
    pub file_mtimes: HashMap<String, u64>,

    /// The full serialized vault (arena + graph + asset index).
    pub vault: Vault,
}

impl VaultCache {
    /// Build a fresh cache snapshot from a live vault.
    /// `vault_path` is the root directory that was indexed.
    pub fn build(vault_path: &str, vault: Vault) -> Self {
        // Collect current mtimes for every document file in the arena.
        let file_mtimes = vault
            .arena
            .all_strings()
            .filter(|p| !p.starts_with('#') && is_searchable_path(Path::new(p)))
            .filter_map(|p| {
                let mtime = mtime_secs(Path::new(p))?;
                Some((p.clone(), mtime))
            })
            .collect();

        VaultCache {
            version: CACHE_VERSION,
            vault_path: vault_path.to_string(),
            file_mtimes,
            vault,
        }
    }

    /// Serialize and atomically write the binary cache to `cache_path`.
    pub fn save(&self, cache_path: &Path) -> Result<(), CacheError> {
        if let Some(parent) = cache_path.parent() {
            std::fs::create_dir_all(parent).map_err(CacheError::CreateDir)?;
        }
        let tmp_path = format!("{}.tmp", cache_path.display());
        let tmp_path = Path::new(&tmp_path);
        {
            let file = std::fs::File::create(tmp_path).map_err(CacheError::WriteFile)?;
            let mut writer = std::io::BufWriter::new(file);
            writer
                .write_all(CACHE_MAGIC)
                .map_err(CacheError::WriteFile)?;
            writer
                .write_all(&CACHE_VERSION.to_le_bytes())
                .map_err(CacheError::WriteFile)?;
            bincode::serialize_into(&mut writer, self).map_err(CacheError::Serialize)?;
            writer.flush().map_err(CacheError::WriteFile)?;
            let file = writer
                .into_inner()
                .map_err(|e| CacheError::WriteFile(e.into_error()))?;
            file.sync_all().map_err(CacheError::WriteFile)?;
        }
        std::fs::rename(tmp_path, cache_path).map_err(CacheError::Rename)?;
        Ok(())
    }

    /// Fast (<0.05ms) check if a binary cache exists and has a valid magic header
    /// and compatible version, without deserializing the full payload.
    pub fn is_valid_header(cache_path: &Path) -> bool {
        let Ok(file) = std::fs::File::open(cache_path) else {
            return false;
        };
        let mut reader = std::io::BufReader::new(file);
        let mut magic = [0u8; 4];
        if reader.read_exact(&mut magic).is_err() || &magic != CACHE_MAGIC {
            return false;
        }
        let mut version_bytes = [0u8; 4];
        if reader.read_exact(&mut version_bytes).is_err() {
            return false;
        }
        u32::from_le_bytes(version_bytes) == CACHE_VERSION
    }

    /// Load and deserialize a binary cache from `cache_path`.
    /// Returns `None` if the file is missing (silent — first run), or logs a
    /// `[cache] reject …` reason and returns `None` for any present-but-unusable
    /// file (bad magic/version, bincode failure) so the caller falls back to a
    /// full index with a greppable cause.
    pub fn load(cache_path: &Path) -> Option<Self> {
        // Loud on present-but-unusable, silent on first-run absence: every
        // `None` here costs the caller a full cold reindex, so the reason
        // must be greppable in the `tauri dev` terminal.
        let file = match std::fs::File::open(cache_path) {
            Ok(f) => f,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return None,
            Err(e) => {
                eprintln!("[cache] reject {}: open failed: {e}", cache_path.display());
                return None;
            }
        };
        let mut reader = std::io::BufReader::new(file);
        let mut magic = [0u8; 4];
        if reader.read_exact(&mut magic).is_err() {
            eprintln!("[cache] reject {}: unreadable header", cache_path.display());
            return None;
        }
        if &magic != CACHE_MAGIC {
            eprintln!("[cache] reject {}: bad magic", cache_path.display());
            return None;
        }
        let mut version_bytes = [0u8; 4];
        if reader.read_exact(&mut version_bytes).is_err() {
            eprintln!(
                "[cache] reject {}: unreadable version",
                cache_path.display()
            );
            return None;
        }
        let version = u32::from_le_bytes(version_bytes);
        if version != CACHE_VERSION {
            eprintln!(
                "[cache] reject {}: version {version} != {CACHE_VERSION}",
                cache_path.display()
            );
            return None;
        }
        let cache: VaultCache = match bincode::deserialize_from(&mut reader) {
            Ok(c) => c,
            Err(e) => {
                eprintln!(
                    "[cache] reject {}: bincode failed: {e}",
                    cache_path.display()
                );
                return None;
            }
        };
        if cache.version != CACHE_VERSION {
            eprintln!(
                "[cache] reject {}: inner version {} != {CACHE_VERSION}",
                cache_path.display(),
                cache.version
            );
            return None;
        }
        Some(cache)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn unique_temp_file(prefix: &str) -> std::path::PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let pid = std::process::id();
        std::env::temp_dir().join(format!("{}_{}_{}.bincode", prefix, pid, nanos))
    }

    #[test]
    fn test_cache_roundtrip() {
        let mut vault = Vault::new();
        vault.add_note(
            "a.md",
            "---\ntitle: Doc A\ntags: [rust, perf]\n---\nLink [[b.md]]",
        );
        vault.add_note("b.md", "Back [[a.md]]");
        // Regression: `{{date}}` parses as a YAML flow mapping — a mapping
        // whose KEY is a mapping. The frontmatter JSON-string serde used to
        // fail that ("key must be a string") and abort every cache save
        // (orphaned .tmp, permanent cold boot). Save must now succeed.
        vault.add_note(
            "template.md",
            "---\ntags: [tmpl]\ndate: {{date}}\n---\n# {{title}}\n\nBody.",
        );
        let cache = VaultCache {
            version: CACHE_VERSION,
            vault_path: "/test/vault".to_string(),
            file_mtimes: HashMap::new(),
            vault,
        };

        let temp_file = unique_temp_file("basalt_test_cache");
        cache.save(&temp_file).expect("save binary cache");

        let restored = VaultCache::load(&temp_file).expect("deserialize binary cache");

        let id_a = restored.vault.arena.get_id("a.md");
        let id_b = restored.vault.arena.get_id("b.md");
        assert!(id_a.is_some());
        assert!(id_b.is_some());

        let fwd_a = restored.vault.graph.get_forward_links(id_a.unwrap());
        assert!(fwd_a.is_some());
        assert!(fwd_a.unwrap().contains(&id_b.unwrap()));

        let meta_a = restored.vault.metadata("a.md").expect("meta_a");
        // ADR-041 sorts + dedups tags in extract_metadata (sorted tag order is
        // the parser contract, not document order).
        assert_eq!(meta_a.tags, vec!["perf", "rust"]);
        let id_t = restored.vault.arena.get_id("template.md");
        assert!(id_t.is_some(), "template doc must round-trip");
        assert!(
            restored.vault.metadata("template.md").is_some(),
            "template frontmatter must round-trip"
        );

        let _ = std::fs::remove_file(temp_file);
    }

    #[test]
    fn test_cache_rejects_corrupted_magic() {
        let temp_file = unique_temp_file("basalt_test_magic");
        std::fs::write(&temp_file, b"NOTB\x02\x00\x00\x00corrupted data").unwrap();
        assert!(VaultCache::load(&temp_file).is_none());
        let _ = std::fs::remove_file(temp_file);
    }

    #[test]
    fn test_cache_rejects_version_mismatch() {
        let temp_file = unique_temp_file("basalt_test_version");
        std::fs::write(&temp_file, b"BSLT\x01\x00\x00\x00old format data").unwrap();
        assert!(VaultCache::load(&temp_file).is_none());
        let _ = std::fs::remove_file(temp_file);
    }
}
