//! Shared test support for the command modules.

use crate::app_state::AppState;

/// Build an isolated temp vault: a fresh `AppState` plus three notes
/// (`a.md`, `b.md`, `c.md`) with wikilink content, `vault_path` set to the
/// root. Callers create and index assets on top as needed.
pub fn temp_vault() -> (std::path::PathBuf, AppState) {
    use std::time::{SystemTime, UNIX_EPOCH};
    let n = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let root = std::env::temp_dir().join(format!("basalt-rename-test-{n}"));
    std::fs::create_dir_all(&root).unwrap();

    let a = root.join("a.md");
    let b = root.join("b.md");
    let c = root.join("c.md");
    std::fs::write(&a, "See [[b]] and [[b#Heading]].\n").unwrap();
    std::fs::write(&b, "I am B.\n").unwrap();
    std::fs::write(&c, "Unrelated.\n").unwrap();

    let state = AppState::default();
    let session = std::sync::Arc::new(crate::core::session::VaultSession::new(
        root.clone(),
        state.generation_token(),
    ));
    for p in [&a, &b, &c] {
        let str = p.to_string_lossy().to_string();
        let content = std::fs::read_to_string(p).unwrap();
        session.vault.write().add_note(&str, &content);
    }
    *state.session.write() = Some(session);
    (root, state)
}
#[cfg(test)]
mod untitled_name_tests {
    use super::super::first_available_untitled_name;

    fn test_dir(label: &str) -> std::path::PathBuf {
        use std::time::{SystemTime, UNIX_EPOCH};
        let n = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("basalt-untitled-{label}-{n}"));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn untitled_sequence_start() {
        let dir = test_dir("empty");
        let name =
            first_available_untitled_name(&dir, |d, n| Ok(d.join(format!("{n}.md")).exists()))
                .unwrap();
        assert_eq!(name, "Untitled");
    }

    #[test]
    fn untitled_skips_existing() {
        let dir = test_dir("skip");
        std::fs::write(dir.join("Untitled.md"), "").unwrap();
        std::fs::write(dir.join("Untitled 1.md"), "").unwrap();
        let name =
            first_available_untitled_name(&dir, |d, n| Ok(d.join(format!("{n}.md")).exists()))
                .unwrap();
        assert_eq!(name, "Untitled 2");
    }

    #[test]
    fn untitled_errors_when_full() {
        let dir = test_dir("full");
        for i in 0..100u32 {
            let n = if i == 0 {
                "Untitled".into()
            } else {
                format!("Untitled {i}")
            };
            std::fs::write(dir.join(format!("{n}.md")), "").unwrap();
        }
        let result =
            first_available_untitled_name(&dir, |d, n| Ok(d.join(format!("{n}.md")).exists()));
        assert!(result.is_err());
    }
}

#[cfg(test)]
mod resolve_md_path_tests {
    use super::super::resolve_md_path;
    use super::temp_vault;

    #[test]
    fn resolves_absolute_and_relative_paths() {
        let (root, state) = temp_vault();
        let a_abs = basalt_types::path_utils::canonicalize(root.join("a.md")).unwrap();

        // Absolute path
        let res_abs = resolve_md_path(&a_abs.to_string_lossy(), &state).expect("resolve absolute");
        assert_eq!(res_abs, a_abs);

        // Vault-relative path with extension
        let res_rel = resolve_md_path("a.md", &state).expect("resolve relative with ext");
        assert_eq!(res_rel, a_abs);

        // Vault-relative path without extension
        let res_stem = resolve_md_path("a", &state).expect("resolve relative stem");
        assert_eq!(res_stem, a_abs);

        // Nested relative path
        let nested_dir = root.join("subfolder");
        std::fs::create_dir_all(&nested_dir).unwrap();
        let nested_file = nested_dir.join("nested.md");
        std::fs::write(&nested_file, "nested content").unwrap();
        let nested_file = basalt_types::path_utils::canonicalize(&nested_file).unwrap();
        let res_nested = resolve_md_path("subfolder/nested.md", &state).expect("resolve nested");
        assert_eq!(res_nested, nested_file);

        // Non-existent path
        let err_missing = resolve_md_path("nonexistent.md", &state);
        assert!(err_missing.is_err());
    }
}

#[cfg(test)]
mod moved_embed_rewrite_tests {
    use super::temp_vault;
    use crate::commands::common::rewrite_moved_asset_embeds;

    /// The embed rewrite is recomputed by the lane on the bytes read under
    /// the note's write lock; the pre-scan only selects the candidate.
    #[test]
    fn moved_asset_embeds_rewrite_through_the_lane() {
        let (root, state) = temp_vault();
        std::fs::write(root.join("a.md"), "![[img]]\n").unwrap();
        state
            .session()
            .unwrap()
            .vault
            .write()
            .add_note("a.md", "![[img]]\n");
        let moved = vec![("img.png".to_string(), "moved.png".to_string())];

        let count = rewrite_moved_asset_embeds(&state, &root, &moved).unwrap();

        assert_eq!(count, 1);
        assert_eq!(
            std::fs::read_to_string(root.join("a.md")).unwrap(),
            "![[moved]]\n"
        );
    }
}
