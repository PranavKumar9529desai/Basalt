use super::*;
use basalt_types::FileType;

const SAMPLE_HASH: [u8; 16] = [0xab; 16];
const SAME_HASH: [u8; 16] = [0x12; 16];

fn sample_asset(rel: &str) -> AssetInfo {
    AssetInfo {
        path: rel.into(),
        file_type: infer_file_type(rel),
        mime_type: infer_mime_type(rel).to_string().into(),
        size_bytes: 1024,
        content_hash: Some(SAMPLE_HASH),
        width: None,
        height: None,
        embeds_by: Vec::new().into(),
        linked_by: Vec::new().into(),
    }
}

#[test]
fn test_infer_file_type() {
    assert_eq!(infer_file_type("photo.png"), FileType::Image);
    assert_eq!(infer_file_type("photo.JPG"), FileType::Image);
    assert_eq!(infer_file_type("video.mp4"), FileType::Video);
    assert_eq!(infer_file_type("song.flac"), FileType::Audio);
    assert_eq!(infer_file_type("report.pdf"), FileType::Document);
    assert_eq!(infer_file_type("archive.zip"), FileType::Other);
}

#[test]
fn test_infer_mime_type() {
    assert_eq!(infer_mime_type("a.png"), "image/png");
    assert_eq!(infer_mime_type("a.webp"), "image/webp");
    assert_eq!(infer_mime_type("a.mp3"), "audio/mpeg");
    assert_eq!(infer_mime_type("a.unknown"), "application/octet-stream");
}

#[test]
fn test_compute_md5_deterministic() {
    let h1 = compute_md5(b"hello world");
    let h2 = compute_md5(b"hello world");
    assert_eq!(h1, h2);
    assert_eq!(h1.len(), 32); // hex-encoded MD5 is 32 chars
}

#[test]
fn test_compute_md5_differs_for_different_content() {
    let h1 = compute_md5(b"hello");
    let h2 = compute_md5(b"world");
    assert_ne!(h1, h2);
}

#[test]
fn test_asset_index_upsert_and_get() {
    let mut idx = AssetIndex::new();
    let a = sample_asset("img/photo.png");
    idx.upsert(a.clone());
    assert_eq!(idx.len(), 1);
    assert_eq!(idx.get("img/photo.png").unwrap().path, "img/photo.png");
}

#[test]
fn test_asset_index_remove() {
    let mut idx = AssetIndex::new();
    idx.upsert(sample_asset("a.png"));
    assert!(idx.remove("a.png").is_some());
    assert!(idx.is_empty());
}

#[test]
fn test_register_embeds_by_basename() {
    let mut idx = AssetIndex::new();
    idx.upsert(sample_asset("assets/image.png"));

    idx.register_embeds("note.md", &[basalt_types::CompactString::from("image.png")]);

    let a = idx.get("assets/image.png").unwrap();
    assert_eq!(a.embeds_by, vec!["note.md"]);
}

#[test]
fn test_register_links_by_rel_path() {
    let mut idx = AssetIndex::new();
    idx.upsert(sample_asset("docs/diagram.pdf"));

    idx.register_links(
        "note.md",
        &[basalt_types::CompactString::from("docs/diagram.pdf")],
    );

    let a = idx.get("docs/diagram.pdf").unwrap();
    assert_eq!(a.linked_by, vec!["note.md"]);
}

#[test]
fn test_no_duplicate_references() {
    let mut idx = AssetIndex::new();
    idx.upsert(sample_asset("a.png"));

    idx.register_embeds(
        "note.md",
        &[
            basalt_types::CompactString::from("a.png"),
            basalt_types::CompactString::from("a.png"),
        ],
    );

    let a = idx.get("a.png").unwrap();
    assert_eq!(a.embeds_by.len(), 1);
}

#[test]
fn test_clear_references() {
    let mut idx = AssetIndex::new();
    idx.upsert(sample_asset("a.png"));
    idx.register_embeds("note.md", &[basalt_types::CompactString::from("a.png")]);

    idx.clear_references();
    let a = idx.get("a.png").unwrap();
    assert!(a.embeds_by.is_empty());
    assert!(a.linked_by.is_empty());
}

#[test]
fn test_remove_note_references() {
    let mut idx = AssetIndex::new();
    idx.upsert(sample_asset("a.png"));
    idx.upsert(sample_asset("b.png"));
    idx.register_embeds("note1.md", &[basalt_types::CompactString::from("a.png")]);
    idx.register_embeds(
        "note2.md",
        &[
            basalt_types::CompactString::from("a.png"),
            basalt_types::CompactString::from("b.png"),
        ],
    );

    idx.remove_note_references("note1.md");

    let a = idx.get("a.png").unwrap();
    assert_eq!(a.embeds_by, vec!["note2.md"]);
    let b = idx.get("b.png").unwrap();
    assert_eq!(b.embeds_by, vec!["note2.md"]);
}

#[test]
fn test_rename_note_references() {
    let mut idx = AssetIndex::new();
    idx.upsert(sample_asset("a.png"));
    idx.register_embeds("old.md", &[basalt_types::CompactString::from("a.png")]);

    idx.rename_note_references("old.md", "new.md");

    let a = idx.get("a.png").unwrap();
    assert_eq!(a.embeds_by, vec!["new.md"]);
}

#[test]
fn rebuild_relationships_replays_metadata_and_bumps_revision_once() {
    let mut idx = AssetIndex::new();
    idx.upsert(sample_asset("assets/image.png"));
    let mut meta = FileMetadata::new();
    meta.embeds = vec!["image.png".into()].into();

    let before = idx.revision();
    idx.rebuild_relationships(&[("note.md", &meta), ("other.md", &meta)]);

    assert_eq!(
        idx.revision(),
        before + 1,
        "one bump per replay, not per note"
    );
    assert!(idx.relationships_rebuilt());
    assert_eq!(
        idx.get("assets/image.png").unwrap().embeds_by,
        vec!["note.md", "other.md"]
    );
}

#[test]
fn rebuild_relationships_is_a_no_op_when_sets_are_unchanged() {
    let mut idx = AssetIndex::new();
    idx.upsert(sample_asset("a.png"));
    let mut meta = FileMetadata::new();
    meta.embeds = vec!["a.png".into()].into();

    idx.rebuild_relationships(&[("note.md", &meta)]);
    let revision = idx.revision();
    assert!(idx.relationships_rebuilt());

    idx.rebuild_relationships(&[("note.md", &meta)]);
    assert_eq!(
        idx.revision(),
        revision,
        "an unchanged replay must not invalidate snapshots"
    );
}

#[test]
fn rebuild_relationships_without_assets_does_not_arm_or_bump() {
    let mut idx = AssetIndex::new();
    let before = idx.revision();
    let mut meta = FileMetadata::new();
    meta.embeds = vec!["a.png".into()].into();

    idx.rebuild_relationships(&[("note.md", &meta)]);

    assert!(!idx.relationships_rebuilt());
    assert_eq!(idx.revision(), before);
}

#[test]
fn register_embeds_bumps_only_when_a_reference_is_added() {
    let mut idx = AssetIndex::new();
    idx.upsert(sample_asset("a.png"));
    let target = [basalt_types::CompactString::from("a.png")];

    let before = idx.revision();
    idx.register_embeds("note.md", &target);
    assert_eq!(idx.revision(), before + 1);

    let after = idx.revision();
    idx.register_embeds("note.md", &target);
    assert_eq!(
        idx.revision(),
        after,
        "a duplicate reference is not a change"
    );
}

#[test]
fn upsert_with_an_identical_row_does_not_bump_revision() {
    let mut idx = AssetIndex::new();
    let asset = sample_asset("a.png");
    idx.upsert(asset.clone());
    let revision = idx.revision();

    idx.upsert(asset);
    assert_eq!(idx.revision(), revision, "an identical row is not a change");

    let mut updated = sample_asset("a.png");
    updated.size_bytes = 2048;
    idx.upsert(updated);
    assert_eq!(idx.revision(), revision + 1, "a real delta still bumps");
}

#[test]
fn upsert_after_a_replay_requires_a_new_replay() {
    let mut idx = AssetIndex::new();
    idx.upsert(sample_asset("a.png"));
    idx.rebuild_relationships::<FileMetadata>(&[]);
    assert!(idx.relationships_rebuilt());

    idx.upsert(sample_asset("b.png"));
    assert!(
        !idx.relationships_rebuilt(),
        "a new row has no reverse references; the guard must close again"
    );

    idx.rebuild_relationships::<FileMetadata>(&[]);
    assert!(idx.relationships_rebuilt());
}

#[test]
fn clear_references_resets_the_rebuilt_marker() {
    let mut idx = AssetIndex::new();
    idx.upsert(sample_asset("a.png"));
    idx.rebuild_relationships::<FileMetadata>(&[]);
    assert!(idx.relationships_rebuilt());

    idx.clear_references();
    assert!(
        !idx.relationships_rebuilt(),
        "empty lists must not count as a completed replay"
    );
}

#[test]
fn test_audit_report() {
    let mut idx = AssetIndex::new();
    idx.upsert(sample_asset("orphan.png")); // orphan
    idx.upsert({
        let mut a = sample_asset("dup1.png");
        a.content_hash = Some(SAME_HASH);
        a
    });
    idx.upsert({
        let mut a = sample_asset("dup2.png");
        a.content_hash = Some(SAME_HASH);
        a
    });
    // Not an orphan (has embeds)
    idx.upsert({
        let mut a = sample_asset("linked.png");
        a.embeds_by = vec!["note.md".into()].into();
        a
    });

    let report = idx.audit();
    assert_eq!(report.orphan_count, 3); // orphan.png, dup1.png, dup2.png — all have no references
    assert_eq!(report.duplicate_count, 2); // {dup1,dup2} + {orphan,linked} share hashes
}

#[test]
fn test_resolve_case_insensitive() {
    let mut idx = AssetIndex::new();
    idx.upsert(sample_asset("Assets/Photo.PNG"));

    assert!(idx.resolve_asset("assets/photo.png", None).is_some());
    assert!(idx.resolve_asset("Assets/Photo.PNG", None).is_some());
}
#[test]
fn test_resolve_asset_stem_match() {
    let mut idx = AssetIndex::new();
    idx.upsert(sample_asset("_attachments/image.png"));

    // Extension-less target resolves via stem match
    assert!(idx.resolve_asset("image", None).is_some());
    // With extension resolves via exact file_name (pass 2)
    assert!(idx.resolve_asset("image.png", None).is_some());
    // Fully-qualified rel_path resolves (pass 1)
    assert!(idx.resolve_asset("_attachments/image.png", None).is_some());
    // Non-existent name
    assert!(idx.resolve_asset("video.mp4", None).is_none());
}

#[test]
fn orphans_after_removing_notes_fails_closed_until_rebuilt() {
    let mut idx = AssetIndex::new();
    idx.upsert(sample_asset("img.png"));
    let meta = FileMetadata {
        embeds: vec!["img.png".into()].into(),
        ..Default::default()
    };
    idx.set_note_refs("a.md", &meta.embeds, RefKind::Embeds);
    assert!(!idx.relationships_rebuilt());
    assert!(idx
        .orphans_after_removing_notes(&["a.md".into()])
        .is_empty());
}

#[test]
fn orphans_after_removing_notes_returns_only_newly_orphaned_assets() {
    let mut idx = AssetIndex::new();
    idx.upsert(sample_asset("exclusive.png"));
    idx.upsert(sample_asset("shared.png"));
    idx.upsert(sample_asset("linked.pdf"));
    idx.upsert(sample_asset("already-orphan.png"));

    let meta_a = FileMetadata {
        embeds: vec!["exclusive.png".into(), "shared.png".into()].into(),
        links: vec!["linked.pdf".into()].into(),
        ..Default::default()
    };
    let meta_b = FileMetadata {
        embeds: vec!["shared.png".into()].into(),
        ..Default::default()
    };
    idx.rebuild_relationships(&[("a.md", &meta_a), ("b.md", &meta_b)]);

    // Deleting a.md alone orphans exclusive.png and linked.pdf, NOT shared.png or already-orphan.png.
    let only_a: Vec<String> = idx
        .orphans_after_removing_notes(&["a.md".into()])
        .into_iter()
        .map(|a| a.path.to_string())
        .collect();
    assert_eq!(only_a, vec!["exclusive.png", "linked.pdf"]);

    // Deleting both a.md and b.md orphans shared.png as well.
    let both: Vec<String> = idx
        .orphans_after_removing_notes(&["a.md".into(), "b.md".into()])
        .into_iter()
        .map(|a| a.path.to_string())
        .collect();
    assert_eq!(both, vec!["exclusive.png", "linked.pdf", "shared.png"]);

    // Empty input returns empty.
    assert!(idx.orphans_after_removing_notes(&[]).is_empty());
}

#[test]
fn test_resolve_asset_stem_deterministic_tiebreak() {
    let mut idx = AssetIndex::new();
    // Two assets share the stem "image" — shorter rel_path wins.
    idx.upsert(sample_asset("z/image.png"));
    idx.upsert(sample_asset("a/image.png"));

    let resolved = idx.resolve_asset("image", None).unwrap();
    assert_eq!(resolved.path, "a/image.png");
}

#[test]
fn test_all_sorted_by_rel_path() {
    let mut idx = AssetIndex::new();
    idx.upsert(sample_asset("z.png"));
    idx.upsert(sample_asset("a.png"));
    idx.upsert(sample_asset("m.png"));
    let paths: Vec<String> = idx.all().into_iter().map(|a| a.path.to_string()).collect();
    assert_eq!(
        paths,
        vec![
            "a.png".to_string(),
            "m.png".to_string(),
            "z.png".to_string()
        ]
    );
}

#[test]
fn test_resolve_asset_stem_prefers_file_name_when_possible() {
    let mut idx = AssetIndex::new();
    idx.upsert(sample_asset("_attachments/photo.png"));
    idx.upsert(sample_asset("_attachments/other/photo.jpg"));

    // Pass 2 (exact file_name) fires before pass 3 (stem) — file_name
    // "photo.png" == target "photo.png" matches the first asset directly.
    let resolved = idx.resolve_asset("photo.png", None).unwrap();
    assert_eq!(resolved.path, "_attachments/photo.png");
}

#[test]
fn test_resolve_asset_scoped_prefers_local_directory() {
    let mut idx = AssetIndex::new();
    idx.upsert(sample_asset("folder_a/diagram.png"));
    idx.upsert(sample_asset("diagram.png"));

    // Scoped to folder_a: resolves to the sibling asset in folder_a
    let scoped = idx.resolve_asset("diagram.png", Some("folder_a")).unwrap();
    assert_eq!(scoped.path, "folder_a/diagram.png");

    // Scoped with stem only: resolves to the sibling asset in folder_a
    let scoped_stem = idx.resolve_asset("diagram", Some("folder_a")).unwrap();
    assert_eq!(scoped_stem.path, "folder_a/diagram.png");

    // Unscoped: shortest path wins ("diagram.png")
    let unscoped = idx.resolve_asset("diagram.png", None).unwrap();
    assert_eq!(unscoped.path, "diagram.png");
}

#[test]
fn test_register_embeds_scoped_to_source_folder() {
    let mut idx = AssetIndex::new();
    idx.upsert(sample_asset("folder/doc.pdf"));
    idx.upsert(sample_asset("doc.pdf"));

    idx.register_embeds(
        "folder/note.md",
        &[basalt_types::CompactString::from("doc.pdf")],
    );

    assert_eq!(
        idx.get("folder/doc.pdf").unwrap().embeds_by,
        vec!["folder/note.md".to_string()]
    );
    assert!(idx.get("doc.pdf").unwrap().embeds_by.is_empty());
}

#[test]
fn test_asset_index_deserialization_rebuilds_indices() {
    let mut idx = AssetIndex::new();
    idx.upsert(sample_asset("nested/document.pdf"));

    let json = serde_json::to_string(&idx).unwrap();
    let deserialized: AssetIndex = serde_json::from_str(&json).unwrap();

    // Ensure secondary lookups work immediately after deserialization
    assert!(deserialized
        .resolve_asset("nested/document.pdf", None)
        .is_some());
    assert!(deserialized.resolve_asset("document.pdf", None).is_some());
    assert!(deserialized.resolve_asset("document", None).is_some());
}

#[test]
fn test_find_by_hash_in_dir_matches_vault_root() {
    let mut idx = AssetIndex::new();
    let mut root_asset = sample_asset("photo.png");
    root_asset.content_hash = Some([0x11; 16]);
    idx.upsert(root_asset);

    let hash = basalt_types::asset::content_hash_to_hex(&[0x11; 16]);
    assert_eq!(
        idx.find_by_hash_in_dir(&hash, "").unwrap().path,
        "photo.png"
    );
    assert!(idx.find_by_hash_in_dir(&hash, "_attachments").is_none());
}

#[test]
fn test_upsert_new_hash_moves_candidate() {
    let mut idx = AssetIndex::new();
    let mut a = sample_asset("_attachments/a.png");
    a.content_hash = Some([0x01; 16]);
    idx.upsert(a.clone());

    let old_hash = basalt_types::asset::content_hash_to_hex(&[0x01; 16]);
    let new_hash = basalt_types::asset::content_hash_to_hex(&[0x02; 16]);
    assert!(idx.find_by_hash_in_dir(&old_hash, "_attachments").is_some());

    let mut updated = a;
    updated.content_hash = Some([0x02; 16]);
    idx.upsert(updated);
    assert!(idx.find_by_hash_in_dir(&old_hash, "_attachments").is_none());
    assert!(idx.find_by_hash_in_dir(&new_hash, "_attachments").is_some());

    let mut cleared = idx.get("_attachments/a.png").unwrap().clone();
    cleared.content_hash = None;
    idx.upsert(cleared);
    assert!(idx.find_by_hash_in_dir(&new_hash, "_attachments").is_none());
}

#[test]
fn test_remove_clears_hash_bucket() {
    let mut idx = AssetIndex::new();
    let mut a = sample_asset("_attachments/a.png");
    a.content_hash = Some([0x77; 16]);
    idx.upsert(a);

    let hash = basalt_types::asset::content_hash_to_hex(&[0x77; 16]);
    assert!(idx.remove("_attachments/a.png").is_some());
    assert!(idx.find_by_hash_in_dir(&hash, "_attachments").is_none());
}

#[test]
fn test_hash_lookup_survives_bincode_round_trip() {
    let mut idx = AssetIndex::new();
    let mut a = sample_asset("_attachments/a.png");
    a.content_hash = Some([0x77; 16]);
    idx.upsert(a);

    let bytes = bincode::serialize(&idx).unwrap();
    let restored: AssetIndex = bincode::deserialize(&bytes).unwrap();

    let hash = basalt_types::asset::content_hash_to_hex(&[0x77; 16]);
    assert_eq!(
        restored
            .find_by_hash_in_dir(&hash, "_attachments")
            .unwrap()
            .path,
        "_attachments/a.png"
    );
    assert!(restored.find_by_hash_in_dir("h", "").is_none());
}

#[test]
fn pending_embed_flushes_when_asset_arrives_late() {
    let mut idx = AssetIndex::new();
    // Note registers before the asset exists (warm-boot order).
    idx.register_embeds("note.md", &[basalt_types::CompactString::from("photo.png")]);
    assert!(idx.get("photo.png").is_none());

    idx.upsert(sample_asset("attachments/photo.png"));
    assert_eq!(
        idx.get("attachments/photo.png").unwrap().embeds_by,
        vec!["note.md"],
        "the late asset gains the pending reverse reference without a replay"
    );
}

#[test]
fn reregistering_a_note_drops_dropped_embeds_incrementally() {
    let mut idx = AssetIndex::new();
    idx.upsert(sample_asset("a.png"));
    idx.upsert(sample_asset("b.png"));
    idx.register_embeds(
        "note.md",
        &[
            basalt_types::CompactString::from("a.png"),
            basalt_types::CompactString::from("b.png"),
        ],
    );

    let before = idx.revision();
    idx.register_embeds("note.md", &[basalt_types::CompactString::from("a.png")]);
    assert_eq!(
        idx.get("a.png").unwrap().embeds_by,
        vec!["note.md"],
        "kept embed stays"
    );
    assert!(
        idx.get("b.png").unwrap().embeds_by.is_empty(),
        "dropped embed leaves its asset without a replay"
    );
    assert_eq!(idx.revision(), before + 1);

    // Re-registering the identical set is not a change.
    idx.register_embeds("note.md", &[basalt_types::CompactString::from("a.png")]);
    assert_eq!(idx.revision(), before + 1);
}

#[test]
fn remove_note_references_for_unknown_note_is_a_no_op() {
    let mut idx = AssetIndex::new();
    idx.upsert(sample_asset("a.png"));
    idx.register_embeds("note.md", &[basalt_types::CompactString::from("a.png")]);
    let before = idx.revision();

    idx.remove_note_references("ghost.md");
    assert_eq!(idx.revision(), before, "no scan, no bump");
    assert_eq!(idx.get("a.png").unwrap().embeds_by, vec!["note.md"]);
}

#[test]
fn removed_asset_readded_at_same_path_regains_pending_refs() {
    let mut idx = AssetIndex::new();
    idx.upsert(sample_asset("a.png"));
    idx.register_embeds("note.md", &[basalt_types::CompactString::from("a.png")]);

    idx.remove("a.png");
    idx.upsert(sample_asset("a.png"));
    assert_eq!(
        idx.get("a.png").unwrap().embeds_by,
        vec!["note.md"],
        "remove converts the note's refs to pending; re-add flushes them"
    );
}

#[test]
fn plain_note_to_note_wikilinks_do_not_enter_pending_asset_maps() {
    let mut idx = AssetIndex::new();
    idx.register_links(
        "notes/a.md",
        &[
            basalt_types::CompactString::from("Other Note"),
            basalt_types::CompactString::from("Other.md"),
            basalt_types::CompactString::from("folder/board.canvas"),
        ],
    );
    idx.register_embeds(
        "notes/a.md",
        &[basalt_types::CompactString::from("Another Note")],
    );
    assert!(
        idx.pending_by_key.is_empty(),
        "note links stay out of pending maps"
    );
    assert!(
        idx.refs_by_note.is_empty(),
        "note-only links allocate no by-note entry"
    );
}

#[test]
fn asset_pending_targets_flush_for_recognized_and_unknown_extensions() {
    let mut idx = AssetIndex::new();
    idx.register_links(
        "note.md",
        &[
            basalt_types::CompactString::from("photo.png"),
            basalt_types::CompactString::from("Plan.base"),
            basalt_types::CompactString::from("sketch.tldraw"),
        ],
    );
    assert!(!idx.pending_by_key.is_empty());
    idx.upsert(sample_asset("attachments/photo.png"));
    idx.upsert(sample_asset("Plan.base"));
    idx.upsert(sample_asset("sketch.tldraw"));
    assert_eq!(
        idx.get("attachments/photo.png").unwrap().linked_by,
        vec!["note.md"]
    );
    assert_eq!(idx.get("Plan.base").unwrap().linked_by, vec!["note.md"]);
    assert_eq!(idx.get("sketch.tldraw").unwrap().linked_by, vec!["note.md"]);
    assert!(idx.pending_by_key.is_empty());
}

#[test]
fn extensionless_embed_stem_still_flushes_when_asset_arrives_late() {
    let mut idx = AssetIndex::new();
    idx.register_embeds("note.md", &[basalt_types::CompactString::from("image")]);
    idx.upsert(sample_asset("attachments/image.png"));
    assert_eq!(
        idx.get("attachments/image.png").unwrap().embeds_by,
        vec!["note.md"]
    );
}
