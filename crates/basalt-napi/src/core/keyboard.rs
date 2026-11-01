//! Intercepts raw keyboard events before CEF's browser accelerator table consumes them.

#[cfg(feature = "cef")]
use crate::tauri::{AppHandle, Emitter};
#[cfg(feature = "cef")]
use tauri_runtime_cef::cef::{self, sys::cef_event_flags_t, sys::cef_key_event_type_t};

/// Intercepts Chromium-swallowed browser accelerators and dispatches them via Tauri IPC.
///
/// Returns `true` if the event was handled and should be swallowed by CEF.
#[cfg(feature = "cef")]
pub fn handle_pre_key(event: &cef::KeyEvent, app: &AppHandle) -> bool {
    let keydown_type: cef::KeyEventType = cef_key_event_type_t::KEYEVENT_RAWKEYDOWN.into();
    if event.type_ != keydown_type {
        return false;
    }

    #[cfg(windows)]
    let modifiers = event.modifiers as i32;
    #[cfg(not(windows))]
    let modifiers = event.modifiers;

    #[cfg(not(target_os = "macos"))]
    let cmd_or_ctrl = (modifiers & (cef_event_flags_t::EVENTFLAG_CONTROL_DOWN.0)) != 0;
    #[cfg(target_os = "macos")]
    let cmd_or_ctrl = (modifiers & (cef_event_flags_t::EVENTFLAG_COMMAND_DOWN.0)) != 0;

    let shift = (modifiers & (cef_event_flags_t::EVENTFLAG_SHIFT_DOWN.0)) != 0;
    let alt = (modifiers & (cef_event_flags_t::EVENTFLAG_ALT_DOWN.0)) != 0;

    let key_code = event.windows_key_code;

    // Ctrl+Shift+T / Cmd+Shift+T: IDC_RESTORE_TAB (84 = 'T')
    if cmd_or_ctrl && shift && !alt && key_code == 84 {
        let _ = app.emit("app://accelerator", "CmdOrCtrl+Shift+T");
        return true;
    }

    false
}
