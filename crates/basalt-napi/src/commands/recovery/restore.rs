//! Disk restore and index synchronization for non-`.md` text leaves
//! (`.canvas`, `.excalidraw`, `.base`).

use crate::app_state::AppState;
use crate::core::write_choke::{ExpectedRev, WriteState};
use crate::core::write_lane::{CommitRequest, IndexPolicy};
use crate::error::AppResult;

use super::super::common::resolve_vault_path;

/// Write a restored `.canvas`, `.excalidraw`, or `.base` leaf atomically and
/// synchronize vault, search, and asset indices without altering raw content.
///
/// The restore commits through the write lane like every other save: per-path
/// lock, atomic write, vault/search/VaultDb updates, body-cache refresh and
/// revision bump. The caller records the restore version afterwards.
pub(super) fn write_non_md_recovery_version(
    path: &str,
    content: &str,
    state: &AppState,
) -> AppResult<()> {
    let abs = resolve_vault_path(path, state)?;
    let is_note = basalt_types::is_note_path(&abs);
    let index = if is_note {
        IndexPolicy::Note
    } else {
        IndexPolicy::AssetOnly
    };

    let session = state.session()?;
    let lock = session.note_write_lock(&abs);
    let st = WriteState::from_session(&session);
    let mut req = CommitRequest::new(abs, ExpectedRev::Blind, false, index).noun("file");
    req.touch_timestamps = is_note;
    req.cache_body = is_note;
    st.commit(&lock, req, |_existing| Ok(content.to_string()))?;

    // The tree payload is generation-cached; asset restores emit no watcher
    // event, so their node must invalidate the cache itself.
    if !is_note {
        state.invalidate_tree_cache();
    }
    Ok(())
}
