use crate::{
    app_state::AppState,
    error::{AppError, AppResult},
    host::State,
};
use serde::Serialize;

use super::resolve_base_path;
use crate::commands::files::save_note;
use crate::commands::notes::create_untitled_note;

#[derive(Debug, Serialize)]
pub struct CreateBaseItemResult {
    pub path: String,
    pub name: String,
    /// False when the new note does not satisfy the view's filters.
    pub matched: bool,
    /// True when a filter could not be interpreted while deriving properties.
    pub partial: bool,
}

/// Create a note pre-filled from the view's filters (`+ New`).
pub fn create_base_item(
    path: String,
    view: Option<String>,
    state: State<AppState>,
) -> AppResult<CreateBaseItemResult> {
    let abs = resolve_base_path(&path, &state)?;
    let source = std::fs::read_to_string(&abs)
        .map_err(|error| AppError::Io(format!("failed to read base file: {error}")))?;
    let config = basalt_bases::BaseConfig::parse(&source)
        .map_err(|error| AppError::Validation(error.to_string()))?;
    let plan = basalt_bases::derive_new_item(&config, view.as_deref())
        .map_err(|error| AppError::Validation(error.to_string()))?;

    let configured_folder = config
        .raw()
        .iter()
        .find(|(key, _)| key.as_str() == Some("newItemFolder"))
        .and_then(|(_, value)| value.as_str())
        .map(str::to_string);
    let folder = configured_folder.or(plan.folder.clone());

    let created = create_untitled_note(folder, crate::State(state.inner()))?;
    if !plan.properties.is_empty() {
        let yaml = basalt_bases::frontmatter_yaml(&plan.properties)
            .map_err(|error| AppError::Validation(error.to_string()))?;
        let current = std::fs::read_to_string(crate::commands::common::resolve_md_path(
            &created.path,
            &state,
        )?)
        .unwrap_or_default();
        let content = format!("---\n{yaml}---\n{current}");
        save_note(created.path.clone(), content, crate::State(state.inner()))?;
    }

    let matched = basalt_bases::plan_matches(&config, view.as_deref(), &created.path, &plan.properties)
        .map_err(|error| AppError::Validation(error.to_string()))?;

    Ok(CreateBaseItemResult {
        path: created.path,
        name: created.name,
        matched,
        partial: plan.skipped,
    })
}
