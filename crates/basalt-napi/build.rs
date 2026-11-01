extern crate napi_build;

fn main() {
    napi_build::setup();
    // Node-API symbols (e.g. napi_call_threadsafe_function) are resolved by the Node/Electron
    // runtime at load time, not at compile time. Allow unresolved symbols during unit test linking.
    #[cfg(target_os = "linux")]
    {
        println!("cargo::rustc-link-arg=-Wl,--unresolved-symbols=ignore-all");
    }
    #[cfg(target_os = "macos")]
    {
        println!("cargo::rustc-link-arg=-Wl,-undefined,dynamic_lookup");
    }
}
