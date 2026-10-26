// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[global_allocator]
static GLOBAL: mimalloc::MiMalloc = mimalloc::MiMalloc;

/// mimalloc 3.x `mi_option_purge_delay`: 0 = purge freed pages immediately.
/// `libmimalloc_sys` does not export this experimental option as a constant.
const MI_OPTION_PURGE_DELAY: libmimalloc_sys::mi_option_t = 15;

/// Runs before `main`, and therefore before Tauri/CEF allocate their long-lived
/// structures. Setting this from `main` is too late; the measured release
/// binary keeps ~13 MB less at empty idle and ~40 MB less at 25k notes.
#[ctor::ctor(unsafe)]
fn configure_mimalloc() {
    unsafe {
        libmimalloc_sys::mi_option_set(MI_OPTION_PURGE_DELAY, 0);
    }
}

fn main() {
    tauri_lib::run()
}
