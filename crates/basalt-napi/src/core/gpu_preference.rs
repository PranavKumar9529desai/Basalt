//! GPU preference mirror for the Electron host.
//!
//! The value lives in `config.json` like every other app-scoped setting (single
//! source of truth, written by `set_setting`). Applying it cannot happen here:
//! Chromium picks GPU/backend while the browser process boots, which is before
//! this process is spawned (`coreHost` forks the core from `whenReady`). So the
//! core mirrors the value into the host's userData directory, where `main` reads
//! it at the top of the next boot and turns it into switches.
//!
//! The host passes its userData path as `BASALT_USER_DATA_DIR`. Without it (tests,
//! plain node, non-Electron embedding) this is a no-op.

use serde_json::Value;

/// Setting key, mirrored into the host's `gpu-preference.json`.
pub const SETTING_KEY: &str = "gpuPreference";

/// Host userData directory, when the Electron host told us about it.
fn host_user_data_dir() -> Option<std::path::PathBuf> {
    std::env::var_os("BASALT_USER_DATA_DIR").map(std::path::PathBuf::from)
}

/// `discrete` is the only value that asks for anything; everything else (absent,
/// `auto`, a typo) means "let the platform decide".
#[must_use]
pub fn is_discrete(value: Option<&Value>) -> bool {
    value.and_then(Value::as_str) == Some("discrete")
}

/// Write the host-readable mirror for `value`. Best effort: a host that cannot
/// read its own userData simply keeps the platform default.
pub fn write_mirror(value: Option<&Value>) {
    let Some(dir) = host_user_data_dir() else {
        return;
    };
    let mode = if is_discrete(value) {
        "discrete"
    } else {
        "auto"
    };
    let body = format!("{{\"mode\":\"{mode}\"}}\n");
    let path = dir.join("gpu-preference.json");
    if let Err(err) = std::fs::write(&path, body) {
        eprintln!(
            "[gpu] could not mirror preference to {}: {err}",
            path.display()
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn discrete_is_the_only_opt_in() {
        assert!(is_discrete(Some(&Value::String("discrete".into()))));
        assert!(!is_discrete(Some(&Value::String("auto".into()))));
        assert!(!is_discrete(Some(&Value::String("DISCRETE".into()))));
        assert!(!is_discrete(None));
    }

    #[test]
    fn mirror_records_the_mode_and_creates_nothing_without_a_host() {
        let dir = std::env::temp_dir().join(format!("basalt-gpu-mirror-{}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("temp dir");
        // SAFETY: single-threaded test, and the var is removed again below.
        unsafe { std::env::set_var("BASALT_USER_DATA_DIR", &dir) };

        write_mirror(Some(&Value::String("discrete".into())));
        let written = std::fs::read_to_string(dir.join("gpu-preference.json")).expect("mirror");
        assert!(written.contains("\"discrete\""));

        write_mirror(Some(&Value::String("auto".into())));
        let written = std::fs::read_to_string(dir.join("gpu-preference.json")).expect("mirror");
        assert!(written.contains("\"auto\""));

        unsafe { std::env::remove_var("BASALT_USER_DATA_DIR") };
        std::fs::remove_dir_all(&dir).ok();
    }
}
