//! Save binary attachments to the vault; the extension inference used when
//! naming them lives in `super::infer`.

mod commands;
mod dates;
mod pipeline;

pub use commands::{copy_attachment_from_path, save_attachment, RgbaSize};
pub(crate) use dates::file_mtime_date;
// The one write path for binary assets: paste materialization calls it so
// placement, naming, extension and content-hash dedupe stay in one place.
pub(crate) use pipeline::save_attachment_impl;

// Keep the pipeline internals nameable from the shared test module below.
#[cfg(test)]
use commands::encode_rgba_png;
#[cfg(test)]
use dates::current_date;
#[cfg(test)]
use pipeline::read_external;

#[cfg(test)]
mod tests {
    use super::*;

    use crate::commands::common::tests::temp_vault;
    use basalt_vault::attachment::Settings;

    /// Build settings from legacy keys — the same shape the settings UI has
    /// always written, which also exercises the legacy template mapping.
    fn legacy(organization: &str, naming: &str) -> Settings {
        let map = [
            ("attachmentOrganization", organization),
            ("attachmentNaming", naming),
        ]
        .into_iter()
        .map(|(k, v)| (k.to_string(), serde_json::Value::String(v.to_string())))
        .collect();
        Settings::from_map(&map)
    }

    fn with_path_template(pairs: &[(&str, &str)]) -> Settings {
        let map = pairs
            .iter()
            .map(|(k, v)| (k.to_string(), serde_json::Value::String(v.to_string())))
            .collect();
        Settings::from_map(&map)
    }

    #[test]
    fn current_date_returns_plausible_values() {
        let (y, m, d) = super::current_date();
        assert!((2024..=2030).contains(&y), "year should be around now: {y}");
        assert!((1..=12).contains(&m), "month should be 1..=12: {m}");
        assert!((1..=31).contains(&d), "day should be 1..=31: {d}");
    }

    #[test]
    fn read_external_accepts_file_uris_and_plain_paths() {
        let (root, _state) = temp_vault();
        let src = root.join("photo.png");
        std::fs::write(&src, [0x89u8, b'P', b'N', b'G']).unwrap();

        let (name, data) = read_external(&format!("file://{}", src.display())).unwrap();
        assert_eq!(name, "photo.png");
        assert_eq!(data, vec![0x89u8, b'P', b'N', b'G']);

        let (plain_name, _) = read_external(&src.to_string_lossy()).unwrap();
        assert_eq!(plain_name, "photo.png");
    }

    #[test]
    fn save_impl_writes_then_dedups_on_content_hash() {
        let (root, state) = temp_vault();
        let bytes = b"same-bytes-every-time";
        let settings = legacy("flat", "{original_name}");

        let first = save_attachment_impl("pic.png", bytes, None, &settings, &root, &state).unwrap();
        assert_eq!(first.path, "_attachments/pic.png");
        assert!(root.join("_attachments/pic.png").exists());

        // Same content → dedup returns the existing path rather than pic-1.png.
        let second =
            save_attachment_impl("pic.png", bytes, None, &settings, &root, &state).unwrap();
        assert_eq!(second.path, "_attachments/pic.png");
        assert!(!root.join("_attachments/pic-1.png").exists());

        // Different bytes → collision counter kicks in.
        let third = save_attachment_impl(
            "pic.png",
            b"different-bytes",
            None,
            &settings,
            &root,
            &state,
        )
        .unwrap();
        assert_eq!(third.path, "_attachments/pic-1.png");
    }

    #[test]
    fn save_impl_by_note_org_places_under_note_stem() {
        let (root, state) = temp_vault();

        let res = save_attachment_impl(
            "scan.pdf",
            b"%PDF-1.7",
            Some("projects/report.md"),
            &legacy("by_note", "{original_name}"),
            &root,
            &state,
        )
        .unwrap();
        assert_eq!(res.path, "_attachments/report/scan.pdf");
        assert!(root.join("_attachments/report/scan.pdf").exists());
    }

    #[test]
    fn save_impl_same_folder_places_beside_the_note() {
        let (root, state) = temp_vault();

        let res = save_attachment_impl(
            "report.png",
            &[1u8, 2, 3],
            Some("notes/report.md"),
            &legacy("same_folder", "{original_name}"),
            &root,
            &state,
        )
        .unwrap();
        assert_eq!(res.path, "notes/report.png");
        assert!(root.join("notes/report.png").exists());
    }

    #[test]
    fn save_impl_subfolder_places_under_the_notes_folder() {
        let (root, state) = temp_vault();
        let settings = legacy("subfolder", "{original_name}");

        let res = save_attachment_impl(
            "report.png",
            &[1u8, 2, 3],
            Some("projects/report.md"),
            &settings,
            &root,
            &state,
        )
        .unwrap();
        assert_eq!(res.path, "projects/_attachments/report.png");
        assert!(root.join("projects/_attachments/report.png").exists());

        // A note at the vault root has no folder to host the subfolder beside,
        // so it falls back to the global attachment folder.
        let root_note = save_attachment_impl(
            "cover.png",
            &[4u8, 5, 6],
            Some("index.md"),
            &settings,
            &root,
            &state,
        )
        .unwrap();
        assert_eq!(root_note.path, "_attachments/cover.png");
    }

    #[test]
    fn save_impl_vault_root_ignores_attachment_folder() {
        let (root, state) = temp_vault();

        let res = save_attachment_impl(
            "photo.png",
            b"PNGDATA",
            None,
            &legacy("vault_root", "{original_name}"),
            &root,
            &state,
        )
        .unwrap();
        assert_eq!(res.path, "photo.png");
        assert!(root.join("photo.png").exists());
    }

    #[test]
    fn save_impl_templates_override_legacy_keys() {
        let (root, state) = temp_vault();

        let res = save_attachment_impl(
            "screenshot.png",
            &[9u8, 9, 9],
            Some("projects/report.md"),
            &with_path_template(&[
                ("attachmentOrganization", "flat"),
                ("attachmentPathTemplate", "${attachmentfolder}/${notename}"),
                ("attachmentNameTemplate", "${notename}-${date:YYYY}"),
            ]),
            &root,
            &state,
        )
        .unwrap();
        assert_eq!(res.path, "_attachments/report/report-2026.png");
        assert!(root.join("_attachments/report/report-2026.png").exists());
    }

    #[test]
    fn save_impl_dedups_within_the_resolved_folder_only() {
        let (root, state) = temp_vault();
        let settings = legacy("by_note", "{original_name}");
        let bytes = b"identical-screenshot";

        let a =
            save_attachment_impl("pic.png", bytes, Some("a.md"), &settings, &root, &state).unwrap();
        let b =
            save_attachment_impl("pic.png", bytes, Some("b.md"), &settings, &root, &state).unwrap();

        assert_eq!(a.path, "_attachments/a/pic.png");
        assert_eq!(b.path, "_attachments/b/pic.png");
        assert!(root.join("_attachments/a/pic.png").exists());
        assert!(root.join("_attachments/b/pic.png").exists());
    }

    #[test]
    fn encode_rgba_png_writes_a_decodable_png() {
        // 2x2 RGBA: 16 bytes, red+green+blue+white.
        let rgba = [
            255u8, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255,
        ];
        let png = encode_rgba_png(&rgba, 2, 2).unwrap();

        // Ground truth: the result must be a real, decodable PNG — encoding
        // to a decodable file is the whole point of the RGBA→PNG seam.
        assert!(
            png.starts_with(b"\x89PNG\r\n\x1a\n"),
            "RGBA-encoded bytes must be a real PNG, got {:?}",
            &png[..8.min(png.len())]
        );
        let decoded = image::load_from_memory(&png).expect("PNG must decode");
        assert_eq!(decoded.width(), 2);
        assert_eq!(decoded.height(), 2);
    }

    #[test]
    fn encode_rgba_png_rejects_size_mismatch() {
        // 3 bytes of RGBA for a 2x2 image (expects 16) → must fail rather
        // than silently write a corrupt attachment.
        let err = encode_rgba_png(&[0u8, 0, 0], 2, 2).unwrap_err();
        assert!(err.to_string().contains("expects 16 bytes"), "{err}");
    }

    #[test]
    fn save_impl_writes_real_png_for_rgba_paste() {
        let (root, state) = temp_vault();

        // Simulate the Linux clipboard path: raw RGBA pixels with dims, named
        // "pasted-image.png". The saved file must be a genuine PNG on disk.
        let rgba = vec![0u8, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255]; // 2x2 black
        let png = encode_rgba_png(&rgba, 2, 2).unwrap();
        let res = save_attachment_impl(
            "pasted-image.png",
            &png,
            None,
            &legacy("flat", "{original_name}"),
            &root,
            &state,
        )
        .unwrap();

        let written = std::fs::read(root.join(&res.path)).unwrap();
        assert!(
            written.starts_with(b"\x89PNG\r\n\x1a\n"),
            "saved rgba-paste file must be a real PNG (regression: raw RGBA was written before)"
        );
    }

    #[test]
    fn save_impl_data_magic_wins_over_misleading_name_ext() {
        let (root, state) = temp_vault();

        // Content is really a JPEG but the name says .png — extension must
        // come from the magic bytes.
        let jpeg = [0xffu8, 0xd8, 0xff, 0xe0, 0x00, 0x10, b'J', b'F'];
        let res = save_attachment_impl(
            "mislabeled.png",
            &jpeg,
            None,
            &legacy("flat", "{original_name}"),
            &root,
            &state,
        )
        .unwrap();
        assert_eq!(res.path, "_attachments/mislabeled.jpg");
        assert!(root.join("_attachments/mislabeled.jpg").exists());
        assert!(!root.join("_attachments/mislabeled.png").exists());
    }

    #[test]
    fn save_impl_keeps_real_extensions_instead_of_bin() {
        let (root, state) = temp_vault();

        // FLAC has magic bytes but was absent from the old name whitelist:
        // content must decide even when the name lies.
        let flac = [b'f', b'L', b'a', b'C', 0, 0, 0, 0x22, 0, 0, 0, 0];
        let res = save_attachment_impl(
            "recording.xyz",
            &flac,
            None,
            &legacy("flat", "{original_name}"),
            &root,
            &state,
        )
        .unwrap();
        assert_eq!(res.path, "_attachments/recording.flac");

        // AVIF is an ISOBMFF brand, not a distinct signature.
        let mut avif = vec![0u8, 0, 0, 0x20];
        avif.extend_from_slice(b"ftyp");
        avif.extend_from_slice(b"avif");
        avif.extend_from_slice(&[0, 0, 0, 0]);
        let res = save_attachment_impl(
            "paste",
            &avif,
            None,
            &legacy("flat", "{original_name}"),
            &root,
            &state,
        )
        .unwrap();
        assert_eq!(res.path, "_attachments/paste.avif");

        // No sniffable magic: the name's known extension must survive. This is
        // the exact shape of the bug — AAC/M4A used to be written as `.bin`,
        // which no view claims, so the asset vanished from the explorer.
        let res = save_attachment_impl(
            "memo.m4a",
            b"\x00\x01\x02\x03\x04\x05\x06\x07\x08",
            None,
            &legacy("flat", "{original_name}"),
            &root,
            &state,
        )
        .unwrap();
        assert_eq!(res.path, "_attachments/memo.m4a");
    }
}
