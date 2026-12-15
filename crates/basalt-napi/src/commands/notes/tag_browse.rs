//! Tag browsing: which notes carry a key, which carry none, and how healthy
//! the tag set is. Read-only queries over the derived tag index (ADR-108).

use serde::Serialize;

use crate::app_state::AppState;
use crate::error::AppResult;

#[derive(Serialize, ts_rs::TS)]
pub struct TagHygiene {
    /// Distinct canonical tags.
    #[ts(type = "number")]
    pub tags: u64,
    /// Tags used by exactly one note — the churn signal a taxonomy should see.
    #[ts(type = "number")]
    pub singletons: u64,
    /// Notes carrying no tag — counted here so the footer never transfers
    /// the full untagged path list just to render the number.
    #[ts(type = "number")]
    pub untagged: u64,
}

pub fn get_tag_notes(
    tag: String,
    include_descendants: bool,
    state: &AppState,
) -> AppResult<Vec<String>> {
    let session = state.session()?;
    let vault = session.vault.read();
    Ok(if include_descendants {
        vault.tag_notes_including_children(&tag)
    } else {
        vault.tag_notes(&tag)
    })
}

pub fn get_untagged_notes(state: &AppState) -> AppResult<Vec<String>> {
    let session = state.session()?;
    let vault = session.vault.read();
    Ok(vault.untagged_notes())
}

pub fn get_tag_hygiene(state: &AppState) -> AppResult<TagHygiene> {
    let session = state.session()?;
    let vault = session.vault.read();
    let (tags, singletons) = vault.tag_hygiene();
    let untagged = vault.untagged_count();
    Ok(TagHygiene {
        tags,
        singletons,
        untagged,
    })
}
