use basalt_types::DocumentKind;
use basalt_vault::indexer::{
    index_directory, is_dataless_flags, is_dataless_metadata, DATALESS_SKIP_REASON, SF_DATALESS,
};
use basalt_vault::{build_asset_info, prepare_note_batch};
use std::fs;
use tempfile::TempDir;

#[test]
fn sf_dataless_flag_mask_matches_darwin_header() {
    assert_eq!(SF_DATALESS, 0x4000_0000);
    assert_eq!(DATALESS_SKIP_REASON, "icloud dataless placeholder");

    assert!(is_dataless_flags(SF_DATALESS));
    assert!(is_dataless_flags(SF_DATALESS | 0x0000_0002));
    assert!(!is_dataless_flags(0));
    assert!(!is_dataless_flags(!SF_DATALESS));
}

#[test]
fn public_indexing_surface_handles_local_files_with_dataless_guard_enabled() {
    let dir = TempDir::new().expect("create tempdir");
    let root = dir.path();
    fs::create_dir_all(root.join("attachments")).expect("create attachments dir");

    let note_path = root.join("local.md");
    fs::write(
        &note_path,
        "---\ntags: [active]\n---\n# Local\n![[pic.png]]",
    )
    .expect("write note");
    let asset_path = root.join("attachments/pic.png");
    fs::write(&asset_path, b"png-bytes").expect("write asset");

    let note_sym = fs::symlink_metadata(&note_path).expect("note symlink_metadata");
    let asset_sym = fs::symlink_metadata(&asset_path).expect("asset symlink_metadata");
    assert!(!is_dataless_metadata(&note_sym));
    assert!(!is_dataless_metadata(&asset_sym));

    let asset = build_asset_info(&asset_path, root).expect("asset info");
    assert_eq!(asset.path, "attachments/pic.png");
    assert_eq!(asset.size_bytes, 9);
    assert!(asset.content_hash.is_empty());

    let batch = prepare_note_batch(&["local.md".to_string()], root);
    assert_eq!(batch.notes.len(), 1);
    assert!(batch.unreadable.is_empty());
    assert_eq!(batch.notes[0].leaf_kind, Some(DocumentKind::Markdown));
    assert_eq!(batch.notes[0].tags, "active");

    let vault = index_directory(root);
    assert_eq!(vault.note_count(), 1);
    assert!(vault.asset_index.get("attachments/pic.png").is_some());
}
