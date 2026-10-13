use std::fs;
use std::path::Path;

fn main() {
    // Rebuild the SDK (and every `generate_plugin!` guest) whenever the
    // canonical WIT changes — without this, a WIT bump silently ships guests
    // linked against the previous world.
    println!("cargo:rerun-if-changed=wit/plugin.wit");
    // Embed the canonical WIT into a macro so plugin crates call one line:
    // `basalt_plugin_sdk::generate_plugin!();`
    let wit_content = fs::read_to_string(
        Path::new(&std::env::var("CARGO_MANIFEST_DIR").unwrap()).join("wit/plugin.wit"),
    )
    .expect("Failed to read wit/plugin.wit");

    // Escape the WIT as a standard Rust string literal (not raw) so no
    // delimiter can collide: `\` and `"` escaped, newlines as \n.
    let escaped = wit_content
        .replace('\r', "")
        .replace('\\', "\\\\")
        .replace('"', "\\\"")
        .replace('\n', "\\n");

    let generated = format!(
        r#"
#[macro_export]
macro_rules! generate_plugin {{
    () => {{
        $crate::wit_bindgen::generate!({{
            world: "basalt-plugin",
            inline: "{escaped}",
        }});
    }};
}}
"#,
    );

    let out_dir = std::env::var("OUT_DIR").unwrap();
    fs::write(Path::new(&out_dir).join("gen.rs"), generated).expect("Failed to write gen.rs");
}
