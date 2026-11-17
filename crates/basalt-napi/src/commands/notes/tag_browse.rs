//! Tag browsing: which notes carry a key, which carry none, and how healthy
//! the tag set is. Read-only queries over the derived tag index (ADR-111).

use serde::Serialize;

use crate::app_state::AppState;
use crate::error::AppResult;
use crate::host::State;

#[derive(Serialize)]
pub struct TagHygiene {
    /// Distinct canonical tags.
    pub tags: u64,
    /// Tags used by exactly one note — the churn signal a taxonomy should see.
    pub singletons: u64,
}

pub fn get_tag_notes(
    tag: String,
    include_descendants: bool,
    state: State<AppState>,
) -> AppResult<Vec<String>> {
    let session = state.session()?;
    let vault = session.vault.read();
    Ok(if include_descendants {
        vault.tag_notes_including_children(&tag)
    } else {
        vault.tag_notes(&tag)
    })
}

pub fn get_untagged_notes(state: State<AppState>) -> AppResult<Vec<String>> {
    let session = state.session()?;
    let vault = session.vault.read();
    Ok(vault.untagged_notes())
}

pub fn get_tag_hygiene(state: State<AppState>) -> AppResult<TagHygiene> {
    let session = state.session()?;
    let vault = session.vault.read();
    let (tags, singletons) = vault.tag_hygiene();
    Ok(TagHygiene { tags, singletons })
}
