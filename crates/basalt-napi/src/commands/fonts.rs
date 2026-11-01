use font_kit::source::SystemSource;

pub async fn get_system_fonts() -> Result<Vec<String>, String> {
    let mut families = tokio::task::spawn_blocking(|| {
        SystemSource::new()
            .all_families()
            .map_err(|error| format!("font enumeration failed: {error:?}"))
    })
    .await
    .map_err(|error| format!("font enumeration task failed: {error}"))??;

    families.sort_unstable();
    families.dedup();
    Ok(families)
}
