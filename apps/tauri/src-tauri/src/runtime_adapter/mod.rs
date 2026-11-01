//! Compile-time runtime abstraction seam for Basalt.
//!
//! Provides an isolated boundary between:
//! - CEF (`tauri-runtime-cef`): Chromium Embedded Framework 152 runtime
//! - Native (`tauri-runtime-wry`): WebKitGTK (Linux), WebKit (macOS), WebView2 (Windows)

#[cfg(all(feature = "cef", feature = "native"))]
compile_error!(
    "Features 'cef' and 'native' are mutually exclusive. On Linux, linking both \
     GTK3 (tauri-runtime-wry) and GTK4 (tauri-runtime-cef) causes fatal symbol collisions \
     and process abort. Build with either '--features cef' or '--features native'."
);

#[cfg(not(any(feature = "cef", feature = "native")))]
compile_error!("You must select either the 'cef' or 'native' feature.");

#[cfg(feature = "cef")]
mod cef;
#[cfg(all(feature = "cef", not(feature = "native")))]
pub use cef::Adapter;

#[cfg(feature = "native")]
mod native;
#[cfg(all(feature = "native", not(feature = "cef")))]
pub use native::Adapter;
