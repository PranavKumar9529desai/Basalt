//! Rev-keyed metadata bundle (ADR-0140 decision 41) and raw-bytes
//! attachment save for the direct transport.
//!
//! The bundle serves outline + headings + frontmatter + backlinks for one
//! note in a single read, stamped with the vault generation/revision it was
//! read at plus the content MD5 `rev`, instead of the per-accessor
//! whole-note reads the hub used to fan out. Everything is derived from the
//! vault's indexed state and the one note text fetched for the call.

use serde::{Deserialize, Serialize};

use basalt_vault::asset_index::compute_md5;

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};

use super::args::{JsonValue, PathArgs};
use super::common::{canonical_vault_path, relative_vault_path, resolve_md_path};

/// Args for `get_metadata_bundle`.
#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct MetadataBundleArgs {
    pub path: String,
}

/// One ATX/setext heading in a note, with its 1-based line.
#[derive(Debug, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct NoteHeading {
    pub text: String,
    pub level: u32,
    pub line: u32,
}

/// Link-completion outline: heading texts plus `^block` ids, in order.
#[derive(Debug, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct NoteOutline {
    pub headings: Vec<String>,
    pub blocks: Vec<String>,
}

/// One rev-keyed metadata read for a note.
#[derive(Debug, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct MetadataBundleResult {
    /// Vault-relative path the bundle was read for.
    pub path: String,
    /// MD5 of the note content the bundle was derived from.
    pub rev: String,
    /// Vault generation the read ran against.
    #[ts(type = "number")]
    pub generation: u64,
    /// Vault data revision the read ran against.
    #[ts(type = "number")]
    pub revision: u64,
    pub outline: NoteOutline,
    pub headings: Vec<NoteHeading>,
    /// Decoded frontmatter properties as a JSON object, or `null`.
    pub frontmatter: Option<JsonValue>,
    pub backlinks: Vec<basalt_vault::BacklinkContext>,
}

/// Level for a setext underline line, mirroring the editor outline scan:
/// at most 3 spaces of indent, then only `=` or only `-`, with trailing
/// whitespace ignored. A line holding exactly `==` is the highlight
/// delimiter, not an underline.
fn setext_underline_level(line: &str) -> Option<u32> {
    let trimmed_start = line.trim_start();
    if line.len() - trimmed_start.len() > 3 {
        return None;
    }
    let core = trimmed_start.trim_end();
    if core.is_empty() || core == "==" {
        return None;
    }
    if core.chars().all(|c| c == '=') {
        Some(1)
    } else if core.chars().all(|c| c == '-') {
        Some(2)
    } else {
        None
    }
}

/// Scan note text for headings and `^block` ids in one pass.
///
/// Frontmatter lines and fenced code blocks never yield headings; ATX
/// headings follow `basalt_parser::task_scan::atx_heading` (the canonical
/// recognizer) with the editor's ≤3-space indent rule.
pub fn scan_outline(content: &str) -> (Vec<NoteHeading>, Vec<String>) {
    let body_start_line = basalt_types::frontmatter_bounds(content).map_or(1usize, |b| {
        1 + content[..b.body_start].matches('\n').count()
    });
    let lines: Vec<&str> = content.lines().collect();
    let mut headings: Vec<NoteHeading> = Vec::new();
    let mut blocks: Vec<String> = Vec::new();
    let mut fence: Option<char> = None;
    for (index, line) in lines.iter().enumerate() {
        let lineno = index + 1;
        if lineno < body_start_line {
            continue;
        }
        let trimmed = line.trim_start();
        let indent = line.len() - trimmed.len();
        if indent <= 3 {
            if let Some(marker) = trimmed.chars().next().filter(|c| *c == '`' || *c == '~') {
                if trimmed.starts_with(&marker.to_string().repeat(3)) {
                    match fence {
                        Some(open) if open == marker => fence = None,
                        None => fence = Some(marker),
                        _ => {}
                    }
                    continue;
                }
            }
        }
        if fence.is_some() {
            continue;
        }
        if indent <= 3 {
            if let Some(text) = basalt_parser::task_scan::atx_heading(trimmed) {
                let level = trimmed.chars().take_while(|c| *c == '#').count() as u32;
                headings.push(NoteHeading {
                    text: text.trim().to_string(),
                    level,
                    line: lineno as u32,
                });
            } else if !trimmed.trim().is_empty()
                && lines.get(index + 1).is_some_and(|next| {
                    setext_underline_level(next).is_some()
                })
            {
                let level = setext_underline_level(lines[index + 1]).unwrap_or(2);
                headings.push(NoteHeading {
                    text: trimmed.trim().to_string(),
                    level,
                    line: lineno as u32,
                });
            }
        }
        if let Some(block) = trailing_block_ref(line.trim_end()) {
            blocks.push(block);
        }
    }
    (headings, blocks)
}

fn trailing_block_ref(line: &str) -> Option<String> {
    let caret = line.rfind('^')?;
    if caret != 0 && !line[..caret].ends_with(|c: char| c.is_whitespace()) {
        return None;
    }
    let id = &line[caret + 1..];
    let valid = !id.is_empty()
        && id.chars().next().is_some_and(|c| c.is_ascii_alphabetic())
        && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    valid.then(|| id.to_string())
}

fn vault_relative_path(state: &AppState, args_path: &str) -> AppResult<String> {
    let abs = resolve_md_path(args_path, state)?;
    let vault_root = canonical_vault_path(state)?;
    Ok(relative_vault_path(&abs, &vault_root)
        .unwrap_or_else(|_| args_path.replace('\\', "/")))
}

fn frontmatter_value(state: &AppState, args_path: &str) -> AppResult<Option<JsonValue>> {
    let session = state.session()?;
    let abs = resolve_md_path(args_path, state)?;
    let rel = vault_relative_path(state, args_path)?;
    let vault = session.vault.read();
    let abs_key = abs.to_string_lossy().into_owned();
    let meta = vault
        .metadata(&rel)
        .or_else(|| vault.metadata(&abs_key))
        .or_else(|| vault.metadata(args_path));
    let Some(blob) = meta.and_then(|m| m.frontmatter.as_ref()) else {
        return Ok(None);
    };
    let pairs = vault
        .frontmatter_pairs(blob)
        .map_err(|e| AppError::Other(format!("frontmatter decode failed: {e}")))?;
    let mut object = serde_json::Map::with_capacity(pairs.len());
    for (key, value) in pairs {
        if let Ok(encoded) = serde_json::to_value(value) {
            object.insert(key, encoded);
        }
    }
    Ok(Some(JsonValue(serde_json::Value::Object(object))))
}

/// Read outline + headings + frontmatter + backlinks for one note in a
/// single rev-keyed read.
pub fn get_metadata_bundle(
    state: &AppState,
    args: MetadataBundleArgs,
) -> AppResult<MetadataBundleResult> {
    let content = super::files::open_note(
        state,
        PathArgs {
            path: args.path.clone(),
        },
    )?;
    let session = state.session()?;
    let generation = session.token.id();
    let revision = session
        .data_revision
        .load(std::sync::atomic::Ordering::SeqCst);
    let rev = compute_md5(content.as_bytes());
    let (headings, blocks) = scan_outline(&content);
    let outline = NoteOutline {
        headings: headings.iter().map(|h| h.text.clone()).collect(),
        blocks,
    };
    let bundle_path = vault_relative_path(state, &args.path)?;
    let frontmatter = frontmatter_value(state, &args.path)?;
    let backlinks = super::notes::get_backlinks(args.path.clone(), state)?;
    Ok(MetadataBundleResult {
        path: bundle_path,
        rev,
        generation,
        revision,
        outline,
        headings,
        frontmatter,
        backlinks,
    })
}

/// Args for `save_attachment_bytes`: identity travels as JSON, bytes do not.
#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct SaveAttachmentBytesArgs {
    pub name: String,
    #[serde(default)]
    pub note_path: Option<String>,
}

/// Save a raw-bytes attachment through the canonical save pipeline.
pub fn save_attachment_bytes(
    state: &AppState,
    args: SaveAttachmentBytesArgs,
    bytes: Vec<u8>,
) -> AppResult<super::assets::SaveAttachmentResult> {
    super::assets::save_attachment(args.name, bytes, args.note_path, state)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scan_skips_frontmatter_and_fences_and_finds_setext_and_blocks() {
        let content = "---\n# not a heading\ntitle: X\n---\n# Real Title\n\n```\n# code\n```\n\nSub heading\n---\n\nBody ^blk-1\n";
        let (headings, blocks) = scan_outline(content);
        let texts: Vec<&str> = headings.iter().map(|h| h.text.as_str()).collect();
        assert_eq!(texts, ["Real Title", "Sub heading"], "{headings:?}");
        assert_eq!(headings[0].level, 1);
        assert_eq!(headings[0].line, 5);
        assert_eq!(headings[1].level, 2);
        assert_eq!(blocks, ["blk-1"]);
    }

    #[test]
    fn scan_does_not_treat_highlight_only_underline_as_setext() {
        let content = ["==word==", "==", "", "Real", "===="].join("\n");
        let (headings, _blocks) = scan_outline(&content);
        let texts: Vec<&str> = headings.iter().map(|h| h.text.as_str()).collect();
        assert_eq!(texts, ["Real"], "{headings:?}");
        assert_eq!(headings[0].level, 1);
    }

    #[test]
    fn scan_requires_at_most_three_spaces_before_a_setext_underline() {
        let content = "Four\n    ---\n\nThree\n   ---\n\nEq\n    ===\n";
        let (headings, _blocks) = scan_outline(content);
        let texts: Vec<&str> = headings.iter().map(|h| h.text.as_str()).collect();
        assert_eq!(texts, ["Three"], "{headings:?}");
        assert_eq!(headings[0].level, 2);
    }

    #[test]
    fn bundle_returns_outline_headings_frontmatter_and_backlinks() {
        let dir = std::env::temp_dir().join(format!(
            "basalt-bundle-test-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let b_content = "---\ntitle: Bee\n---\n# Head B\n\nSee [[a]].\n";
        std::fs::write(dir.join("b.md"), b_content).unwrap();
        std::fs::write(dir.join("a.md"), "Link to [[b]] here.\n").unwrap();

        let state = AppState::default();
        let session = std::sync::Arc::new(crate::core::session::VaultSession::new(
            dir.clone(),
            state.generation_token(),
        ));
        session.vault.write().add_note("b.md", b_content);
        session
            .vault
            .write()
            .add_note("a.md", "Link to [[b]] here.\n");
        *state.session.write() = Some(session);

        let bundle = get_metadata_bundle(
            &state,
            MetadataBundleArgs {
                path: "b.md".to_string(),
            },
        )
        .expect("metadata bundle");
        assert_eq!(bundle.rev, compute_md5(b_content.as_bytes()));
        assert_eq!(bundle.outline.headings, ["Head B"]);
        assert_eq!(bundle.headings.len(), 1);
        assert_eq!(bundle.headings[0].level, 1);
        let frontmatter = bundle.frontmatter.expect("frontmatter object");
        assert_eq!(frontmatter.0["title"]["value"], serde_json::json!("Bee"));
        assert_eq!(bundle.backlinks.len(), 1, "{:?}", bundle.backlinks);
        assert_eq!(bundle.backlinks[0].path, "a.md");
        assert_eq!(bundle.path, "b.md");

        let abs_bundle = get_metadata_bundle(
            &state,
            MetadataBundleArgs {
                path: dir.join("b.md").to_string_lossy().into_owned(),
            },
        )
        .expect("metadata bundle for an absolute path");
        assert_eq!(abs_bundle.path, "b.md");
    }
}
