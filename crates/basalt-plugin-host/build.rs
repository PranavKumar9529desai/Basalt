fn main() {
    // `bindgen!` in engine.rs reads the WIT at macro-expansion time; cargo
    // doesn't track that file, so a WIT bump would silently ship a stale
    // host world. Force a rebuild whenever the canonical WIT changes.
    println!("cargo:rerun-if-changed=../basalt-plugin-sdk/wit/plugin.wit");
}
