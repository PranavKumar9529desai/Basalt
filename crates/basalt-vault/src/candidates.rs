//! Intent-based candidate seam on `Vault` (ADR-0129): callers ask for the
//! files a surface needs instead of stitching notes + assets themselves.
//! The arena and asset index stay internal storage; surface membership is
//! decided by the vault format table ([`capabilities_for_name`]), with
//! runtime plugin extensions widening only `OpenFile`.

use std::collections::HashSet;

use basalt_types::asset_format::{capabilities_for_name, extension_of};
use basalt_types::{DocumentKind, VaultCapabilities};

use crate::vault::Vault;

/// The vault surface asking for candidates.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum VaultCandidateScope {
    /// File tree: every indexed file, media included.
    Tree,
    /// Quick switcher / open-file suggestions: `in_switcher` formats, plus
    /// any file whose extension was supplied as a plugin extension.
    OpenFile,
    /// `[[` link completion: `in_link_suggest` formats (notes and `.base`).
    InsertLink,
    /// Full-text indexing: `in_fulltext` formats (notes, PDF, Office).
    ///
    /// Reserved: no production caller. The indexer intentionally partitions
    /// raw disk paths with `basalt_types::is_searchable_path`
    /// (`core/indexing.rs`, `basalt-vault::indexer`) because it runs before
    /// the vault is populated — `candidates` reads the populated graph +
    /// asset index, so routing the indexer through here would be circular
    /// on a cold boot. The variant stays as the exhaustive statement of the
    /// scope set (and its tests pin the same set `is_searchable_path`
    /// derives from the table).
    FullTextSearch,
}

impl VaultCandidateScope {
    fn includes(self, capabilities: VaultCapabilities, plugin_match: bool) -> bool {
        match self {
            Self::Tree => true,
            Self::OpenFile => capabilities.in_switcher || plugin_match,
            Self::InsertLink => capabilities.in_link_suggest,
            Self::FullTextSearch => capabilities.in_fulltext,
        }
    }
}

/// One file visible to a vault surface. `capabilities` are the format
/// table's; a plugin extension widens `OpenFile` membership without
/// rewriting them. `leaf_kind` is the note metadata's content-classified
/// kind (assets have none; `.base` is not a `DocumentKind`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct VaultCandidate<'a> {
    pub path: &'a str,
    pub capabilities: VaultCapabilities,
    pub leaf_kind: Option<DocumentKind>,
    pub is_note: bool,
}

/// Composite vault content revision: note structure + asset index, derived
/// live so direct asset upserts (indexer, renames) advance it too.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default)]
pub struct VaultContentRevision {
    pub note_revision: u64,
    pub asset_revision: u64,
}

fn plugin_extension_matches(path: &str, plugin_extensions: &[&str]) -> bool {
    let ext = extension_of(path);
    !ext.is_empty()
        && plugin_extensions.iter().any(|plugin_ext| {
            let plugin_ext = plugin_ext.trim().trim_start_matches('.');
            !plugin_ext.is_empty() && ext.eq_ignore_ascii_case(plugin_ext)
        })
}

impl Vault {
    /// Candidates for `scope`, sorted by path, deduplicated across the
    /// note graph and asset index. `plugin_extensions` are bare or dotted
    /// extensions registered at runtime by plugins (case-insensitive).
    pub fn candidates(
        &self,
        scope: VaultCandidateScope,
        plugin_extensions: &[&str],
    ) -> Vec<VaultCandidate<'_>> {
        let mut note_paths: HashSet<&str> = HashSet::new();
        let mut out = Vec::new();

        for (_id, path, meta) in self.notes() {
            note_paths.insert(path);
            let capabilities = capabilities_for_name(path);
            if scope.includes(
                capabilities,
                plugin_extension_matches(path, plugin_extensions),
            ) {
                out.push(VaultCandidate {
                    path,
                    capabilities,
                    leaf_kind: meta.leaf_kind,
                    is_note: true,
                });
            }
        }

        for asset in self.asset_index.iter() {
            let path = asset.path.as_str();
            if note_paths.contains(path) {
                continue;
            }
            let capabilities = capabilities_for_name(path);
            if scope.includes(
                capabilities,
                plugin_extension_matches(path, plugin_extensions),
            ) {
                out.push(VaultCandidate {
                    path,
                    capabilities,
                    leaf_kind: None,
                    is_note: false,
                });
            }
        }

        out.sort_by(|a, b| a.path.cmp(b.path));
        out
    }

    /// Visit every suggest candidate in one pass over the vault: the union
    /// of `OpenFile` and `InsertLink` scopes with effective capabilities
    /// (plugin extensions widen only `OpenFile`) and backlink popularity.
    /// Returning `false` from `visit` stops iteration (cancellation).
    pub fn for_each_suggest_candidate(
        &self,
        plugin_extensions: &[&str],
        mut visit: impl FnMut(&str, VaultCapabilities, Option<DocumentKind>, u32) -> bool,
    ) {
        for (id, path, meta) in self.notes() {
            let capabilities = capabilities_for_name(path);
            let open_match =
                capabilities.in_switcher || plugin_extension_matches(path, plugin_extensions);
            if !(open_match || capabilities.in_link_suggest) {
                continue;
            }
            let mut effective = capabilities;
            effective.in_switcher = open_match;
            if !visit(path, effective, meta.leaf_kind, self.note_backlinks(id)) {
                return;
            }
        }
        for asset in self.asset_index.iter() {
            let path = asset.path.as_str();
            if self.metadata(path).is_some() {
                continue;
            }
            let capabilities = capabilities_for_name(path);
            let open_match =
                capabilities.in_switcher || plugin_extension_matches(path, plugin_extensions);
            if !(open_match || capabilities.in_link_suggest) {
                continue;
            }
            let mut effective = capabilities;
            effective.in_switcher = open_match;
            if !visit(path, effective, None, 0) {
                return;
            }
        }
    }

    /// Note + asset revisions as one value, for caches that must notice
    /// non-structure changes (`.base`, PDF, plugin files) without reacting
    /// to mtime-only timestamp bumps on content autosaves.
    pub fn content_revision(&self) -> VaultContentRevision {
        VaultContentRevision {
            note_revision: self.structure_revision(),
            asset_revision: self.asset_index.revision(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Vault;
    use basalt_types::{AssetInfo, DocumentKind, FileType};

    fn asset(path: &str) -> AssetInfo {
        AssetInfo {
            path: path.to_string(),
            file_name: path.rsplit('/').next().unwrap_or(path).to_string(),
            file_type: FileType::Other,
            mime_type: "application/octet-stream".to_string(),
            size_bytes: 0,
            content_hash: String::new(),
            width: None,
            height: None,
            embeds_by: Vec::new(),
            linked_by: Vec::new(),
        }
    }

    /// Production-faithful buckets: searchable formats (notes, PDF, Office)
    /// land in the graph metadata, everything else in the asset index.
    fn sample_vault() -> Vault {
        let mut vault = Vault::new();
        vault.add_note("note.md", "# Note\n");
        vault.add_note(
            "board.kanban.md",
            "---\nkanban-plugin: board\n---\n\n## To Do\n",
        );
        vault.add_note("paper.pdf", "");
        vault.add_note("letter.docx", "");
        for path in ["Projects.base", "photo.png", "sketch.tldraw"] {
            vault.upsert_asset(asset(path));
        }
        vault
    }

    fn paths(vault: &Vault, scope: VaultCandidateScope, exts: &[&str]) -> Vec<String> {
        vault
            .candidates(scope, exts)
            .iter()
            .map(|c| c.path.to_string())
            .collect()
    }

    #[test]
    fn candidate_sets_per_scope_without_plugin_extensions() {
        let vault = sample_vault();

        assert_eq!(
            paths(&vault, VaultCandidateScope::Tree, &[]),
            vec![
                "Projects.base",
                "board.kanban.md",
                "letter.docx",
                "note.md",
                "paper.pdf",
                "photo.png",
                "sketch.tldraw",
            ],
            "tree sees every indexed file, media included"
        );
        assert_eq!(
            paths(&vault, VaultCandidateScope::OpenFile, &[]),
            vec![
                "Projects.base",
                "board.kanban.md",
                "letter.docx",
                "note.md",
                "paper.pdf",
            ],
            "switcher: notes + .base + pdf/office, no media, no unknown plugin files"
        );
        assert_eq!(
            paths(&vault, VaultCandidateScope::InsertLink, &[]),
            vec!["Projects.base", "board.kanban.md", "note.md"],
            "link completion: notes + .base only"
        );
        assert_eq!(
            paths(&vault, VaultCandidateScope::FullTextSearch, &[]),
            vec!["board.kanban.md", "letter.docx", "note.md", "paper.pdf"],
            "full-text: notes + pdf/office, never .base"
        );
    }

    #[test]
    fn plugin_extensions_widen_open_file_only() {
        let vault = sample_vault();
        let with_tldraw = vec![
            "Projects.base",
            "board.kanban.md",
            "letter.docx",
            "note.md",
            "paper.pdf",
            "sketch.tldraw",
        ];

        assert_eq!(
            paths(&vault, VaultCandidateScope::OpenFile, &["tldraw"]),
            with_tldraw,
            "a supplied plugin extension joins the switcher"
        );
        assert_eq!(
            paths(&vault, VaultCandidateScope::OpenFile, &[".TLDRAW"]),
            with_tldraw,
            "plugin extensions match case-insensitively, leading dot optional"
        );
        assert_eq!(
            paths(&vault, VaultCandidateScope::InsertLink, &["tldraw"]),
            vec!["Projects.base", "board.kanban.md", "note.md"],
            "plugin extensions do not widen link completion"
        );
        assert_eq!(
            paths(&vault, VaultCandidateScope::FullTextSearch, &["tldraw"]),
            vec!["board.kanban.md", "letter.docx", "note.md", "paper.pdf"],
            "plugin extensions do not widen full-text search"
        );
    }

    #[test]
    fn marker_note_candidate_carries_content_leaf_kind() {
        let vault = sample_vault();
        let candidates = vault.candidates(VaultCandidateScope::OpenFile, &[]);

        let board = candidates
            .iter()
            .find(|c| c.path == "board.kanban.md")
            .expect("marker-note is an open-file candidate");
        assert_eq!(board.leaf_kind, Some(DocumentKind::Kanban));
        assert!(board.is_note);
        assert!(board.capabilities.in_graph);

        let base = candidates
            .iter()
            .find(|c| c.path == "Projects.base")
            .expect(".base is an open-file candidate");
        assert!(!base.is_note);
        assert_eq!(base.leaf_kind, None);
        assert!(base.capabilities.in_switcher && base.capabilities.in_link_suggest);
        assert!(!base.capabilities.in_graph && !base.capabilities.in_fulltext);
    }

    #[test]
    fn base_lifecycle_advances_composite_content_revision() {
        let mut vault = Vault::new();
        vault.add_note("note.md", "# Note\n");
        vault.upsert_asset(asset("Projects.base"));
        let before = vault.content_revision();

        vault.upsert_asset(asset("Other.base"));
        let after_create = vault.content_revision();
        assert_ne!(
            after_create, before,
            "creating a .base advances the composite"
        );
        assert_eq!(
            after_create.note_revision, before.note_revision,
            "a .base create moves only the asset side"
        );

        vault.remove_asset("Other.base");
        vault.upsert_asset(asset("Renamed.base"));
        let after_rename = vault.content_revision();
        assert_ne!(after_rename, after_create, "renaming a .base advances it");

        vault.remove_asset("Renamed.base");
        let after_delete = vault.content_revision();
        assert_ne!(after_delete, after_rename, "deleting a .base advances it");

        vault.add_note("another.md", "# Another\n");
        assert_ne!(
            vault.content_revision(),
            after_delete,
            "note changes advance the same composite"
        );
    }
}
