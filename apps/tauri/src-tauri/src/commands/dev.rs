use std::path::PathBuf;

use crate::error::AppError;

/// Write a developer report (e.g. editor benchmark results) to a temp file so
/// results can be read WITHOUT devtools open (devtools inflate measurements).
/// Deliberately not routed through the vault — reports are not notes.
#[tauri::command]
pub fn write_dev_report(file_name: String, contents: String) -> Result<String, AppError> {
    // Sanitize: plain file name only, no path traversal.
    if file_name.is_empty()
        || !file_name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
        || file_name.starts_with('.')
    {
        return Err(AppError::Validation("invalid file name".to_string()));
    }

    let dir = std::env::temp_dir().join("basalt-reports");
    std::fs::create_dir_all(&dir)?;
    let path: PathBuf = dir.join(file_name);
    std::fs::write(&path, contents)?;
    Ok(path.to_string_lossy().into_owned())
}

/// CEF frame-event marks (spawn-relative µs) for the TTI report: the earliest
/// app-navigation signals, which `PAGE_LOAD_STARTED` (OnLoadStart) lags.
/// Kept out of boot.rs's `collect_ui_marks` because the frame-event handler is
/// registered in lib.rs alongside the marks.
#[tauri::command]
pub fn get_nav_marks() -> std::collections::HashMap<String, u64> {
    crate::collect_nav_marks().into_iter().collect()
}

/// Clock bridge for the TTI report: wall-clock epoch captured at
/// PROCESS_START, current spawn-relative uptime, and the exec→run gap.
///
/// The webview converts a `performance.now()` mark to spawn-relative ms as
/// `timeOrigin + mark - process_epoch_ms`. Calling this twice and comparing
/// the residuals measures clock skew + IPC latency, so the report can say
/// how much to trust a cross-domain subtraction instead of silently mixing
/// two clocks (which produced a 46-minute "TTI" and a bogus 127 ms gap).
#[derive(serde::Serialize)]
pub struct ClockAnchor {
    process_epoch_ms: u64,
    uptime_ms: u64,
    /// None off Linux (procfs only).
    exec_to_main_ms: Option<u64>,
}

#[tauri::command]
pub fn get_clock_anchor() -> ClockAnchor {
    ClockAnchor {
        process_epoch_ms: crate::PROCESS_EPOCH_MS.get().copied().unwrap_or(0),
        uptime_ms: crate::process_uptime_ms().unwrap_or(0),
        exec_to_main_ms: crate::EXEC_TO_MAIN_MS.get().copied(),
    }
}

/// Print a webview console message to Rust stdout so agents/logs can read it
/// without opening devtools (WebKitGTK has no CDP so we can't attach from the
/// shell otherwise). Debug-build-only; no stdout spam in release.
#[tauri::command]
pub fn dev_console(msg: String) {
    if std::env::var("BASALT_DEV_CONSOLE").ok().as_deref() == Some("1") {
        println!("[webview] {msg}");
    }
}
