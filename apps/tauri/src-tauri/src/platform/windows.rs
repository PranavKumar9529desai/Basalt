//! Windows pre-boot: startup crash diagnostics.
//!
//! Release builds detach stdout/stderr via `windows_subsystem`, so a CEF init
//! failure or early panic before the webview paints would otherwise die
//! silently. This adapter persists to `%LOCALAPPDATA%\Basalt\crash.log` AND
//! pops a native dialog, so Windows users always see the reason.
use std::fmt::Write as _;
use std::path::PathBuf;

/// Install early-boot diagnostics before the CEF runtime starts. With
/// `panic = "abort"` the hook still runs before aborting; the backtrace
/// capture is force-enabled because `RUST_BACKTRACE` is never set for
/// end users launching from a shortcut.
pub fn install_startup_diagnostics() {
    std::panic::set_hook(Box::new(|info| {
        let mut report = format!("Basalt panicked during startup: {info}\n");
        // Best-effort: never let crash reporting panic recursively.
        let backtrace = std::backtrace::Backtrace::force_capture();
        let _ = writeln!(report, "{backtrace}");
        let dir = crash_dir();
        let _ = std::fs::create_dir_all(&dir);
        let _ = std::fs::write(dir.join("crash.log"), report);
    }));
}

pub fn show_startup_error(reason: &str) {
    let dir = crash_dir();
    let _ = std::fs::create_dir_all(&dir);
    let _ = std::fs::write(
        dir.join("crash.log"),
        format!("Basalt failed to start: {reason}\n"),
    );
    let _ = rfd::MessageDialog::new()
        .set_title("Basalt failed to start")
        .set_description(reason)
        .set_level(rfd::MessageLevel::Error)
        .show();
}

fn crash_dir() -> PathBuf {
    std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir)
        .join("Basalt")
}
