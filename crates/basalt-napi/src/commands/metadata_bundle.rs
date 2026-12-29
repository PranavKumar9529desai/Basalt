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

use super::args::{
    ExpectedRev, JsonValue, PathArgs, SaveDocumentBytesArgs, SaveDrawingBytesArgs,
};
use super::common::{canonical_vault_path, relative_vault_path, resolve_md_path, resolve_vault_path};
use crate::ipc::contract::BinaryBodyBytes;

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

/// Scan note text for headings and `^block` ids.
///
/// The recognizer is `basalt_parser::subpath::scan_outline` (ADR-0145) — the
/// same one the renderer reaches through the WASM seam and the outgoing-links
/// panel uses for subpath matching. This function only maps its result onto
/// the bundle's wire shape.
pub fn scan_outline(content: &str) -> (Vec<NoteHeading>, Vec<String>) {
    let outline = basalt_parser::subpath::scan_outline(content);
    let headings = outline
        .headings
        .into_iter()
        .map(|heading| NoteHeading {
            text: heading.text,
            level: heading.level,
            line: heading.line,
        })
        .collect();
    (headings, outline.blocks)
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

/// Small metadata side of binary-body document reads (`open_canvas_with_rev`,
/// `read_drawing_with_rev`, `read_kanban_with_rev`, `read_calendar_with_rev`).
/// The structured model / raw canvas text travels in the frame's binary body.
#[derive(Debug, Serialize, ts_rs::TS)]
pub struct DocumentRevision {
    pub rev: String,
}

fn utf8_body(bytes: Vec<u8>, noun: &str) -> AppResult<String> {
    String::from_utf8(bytes)
        .map_err(|e| AppError::Io(format!("failed to read {noun}: {e}")))
}

fn json_body<T: Serialize>(value: &T) -> AppResult<Vec<u8>> {
    serde_json::to_vec(value).map_err(|e| AppError::Other(e.to_string()))
}

/// Byte-input `save_note_with_rev`: args JSON + raw UTF-8 note bytes.
pub fn save_note_with_rev_bytes(
    state: &AppState,
    args: super::args::SaveNoteWithRevBytesArgs,
    bytes: Vec<u8>,
) -> AppResult<super::SaveNoteResult> {
    let content = String::from_utf8(bytes)
        .map_err(|_| AppError::Validation("note content must be valid UTF-8".to_string()))?;
    super::files::save_note_with_rev(
        state,
        super::args::SaveNoteWithRevArgs {
            path: args.path,
            content,
            expected_rev: args.expected_rev,
            force: args.force,
        },
    )
}

/// Byte-input `save_canvas`: raw UTF-8 canvas JSON bytes.
pub fn save_canvas_bytes(
    state: &AppState,
    args: SaveDocumentBytesArgs,
    bytes: Vec<u8>,
) -> AppResult<String> {
    let content = utf8_body(bytes, "canvas content")?;
    super::canvas::save_canvas(
        args.path,
        content,
        ExpectedRev::from_wire(&args.expected_rev),
        args.force == Some(true),
        state,
    )
}

/// Byte-input `save_drawing`: data JSON bytes + optional raw markdown in args.
pub async fn save_drawing_bytes(
    state: &AppState,
    args: SaveDrawingBytesArgs,
    bytes: Vec<u8>,
) -> AppResult<String> {
    let data_json = utf8_body(bytes, "drawing content")?;
    super::drawing::save_drawing(
        args.path,
        data_json,
        args.raw_markdown,
        ExpectedRev::from_wire(&args.expected_rev),
        args.force == Some(true),
        state,
    )
    .await
}

/// Byte-input `save_kanban`: serialized `KanbanBoard` JSON bytes.
pub fn save_kanban_bytes(
    state: &AppState,
    args: SaveDocumentBytesArgs,
    bytes: Vec<u8>,
) -> AppResult<String> {
    let board: basalt_kanban::KanbanBoard = serde_json::from_slice(&bytes)
        .map_err(|e| AppError::Validation(format!("invalid kanban board payload: {e}")))?;
    super::kanban::save_kanban(
        args.path,
        board,
        ExpectedRev::from_wire(&args.expected_rev),
        args.force == Some(true),
        state,
    )
}

/// Byte-input `save_calendar`: serialized `CalendarModel` JSON bytes.
pub fn save_calendar_bytes(
    state: &AppState,
    args: SaveDocumentBytesArgs,
    bytes: Vec<u8>,
) -> AppResult<String> {
    let model: basalt_calendar::CalendarModel = serde_json::from_slice(&bytes)
        .map_err(|e| AppError::Validation(format!("invalid calendar model payload: {e}")))?;
    super::event_calendar::save_calendar(
        args.path,
        model,
        ExpectedRev::from_wire(&args.expected_rev),
        args.force == Some(true),
        state,
    )
}

fn canvas_document_path(path: &str, state: &AppState) -> AppResult<std::path::PathBuf> {
    if std::path::Path::new(path).is_absolute() {
        return Err(AppError::Validation(
            "path must be vault-relative".to_string(),
        ));
    }
    if std::path::Path::new(path).extension().and_then(|e| e.to_str()) != Some("canvas") {
        return Err(AppError::Validation(
            "only .canvas files are supported".to_string(),
        ));
    }
    resolve_vault_path(path, state)
}

/// Binary-body `open_canvas_with_rev`: `{rev}` metadata + raw UTF-8 canvas bytes.
pub fn open_canvas_with_rev_bundle(
    state: &AppState,
    args: PathArgs,
) -> AppResult<(DocumentRevision, BinaryBodyBytes)> {
    let abs = canvas_document_path(&args.path, state)?;
    let bytes =
        std::fs::read(&abs).map_err(|e| AppError::Io(format!("failed to read file: {e}")))?;
    let _valid = std::str::from_utf8(&bytes)
        .map_err(|e| AppError::Io(format!("failed to read file: {e}")))?;
    Ok((
        DocumentRevision {
            rev: compute_md5(&bytes),
        },
        BinaryBodyBytes::from(bytes),
    ))
}

/// Binary-body `read_drawing_with_rev`: `{rev}` metadata + serialized
/// `DrawingPayload` JSON bytes.
pub fn read_drawing_with_rev_bundle(
    state: &AppState,
    args: PathArgs,
) -> AppResult<(DocumentRevision, BinaryBodyBytes)> {
    let result = super::drawing::read_drawing_with_rev(args.path, state)?;
    Ok((
        DocumentRevision { rev: result.rev },
        BinaryBodyBytes::from(json_body(&result.payload)?),
    ))
}

/// Binary-body `read_kanban_with_rev`: `{rev}` metadata + serialized
/// `KanbanBoard` JSON bytes.
pub fn read_kanban_with_rev_bundle(
    state: &AppState,
    args: PathArgs,
) -> AppResult<(DocumentRevision, BinaryBodyBytes)> {
    let result = super::kanban::read_kanban_with_rev(args.path, state)?;
    Ok((
        DocumentRevision { rev: result.rev },
        BinaryBodyBytes::from(json_body(&result.board)?),
    ))
}

/// Binary-body `read_calendar_with_rev`: `{rev}` metadata + serialized
/// `CalendarModel` JSON bytes.
pub fn read_calendar_with_rev_bundle(
    state: &AppState,
    args: PathArgs,
) -> AppResult<(DocumentRevision, BinaryBodyBytes)> {
    let result = super::event_calendar::read_calendar_with_rev(args.path, state)?;
    Ok((
        DocumentRevision { rev: result.rev },
        BinaryBodyBytes::from(json_body(&result.model)?),
    ))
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
