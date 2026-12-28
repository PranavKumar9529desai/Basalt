extern crate napi_build;

fn main() {
    napi_build::setup();
    // Node-API symbols (e.g. napi_call_threadsafe_function) are resolved by the Node/Electron
    // runtime at load time, not at compile time. Allow unresolved symbols during unit test linking.
    #[cfg(target_os = "linux")]
    {
        println!("cargo::rustc-link-arg=-Wl,--unresolved-symbols=ignore-all");
        // Defer Node-API symbol lookup until call time so test binaries run on
        // Linux runners whose linker defaults to `-z now` (eager binding).
        println!("cargo::rustc-link-arg=-Wl,-z,lazy");
    }
    #[cfg(target_os = "macos")]
    {
        println!("cargo::rustc-link-arg=-Wl,-undefined,dynamic_lookup");
    }
}
