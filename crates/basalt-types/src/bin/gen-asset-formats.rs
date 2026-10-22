//! Generates the TypeScript copy of the asset format table.
//!
//! `packages/ui` and `packages/editor` must never import Tauri (layer rule), so
//! they cannot read the table over IPC. Instead the table is emitted as a
//! checked-in TypeScript module, and `--check` fails the build when the two
//! copies drift.
//!
//! ```text
//! cargo run -p basalt-types --bin gen-asset-formats
//! ```
//!
//! Drift is detected by `bun run check:asset-formats`, which regenerates,
//! formats, and diffs — so the check stays correct even if the formatter's
//! style changes.

use std::fmt::Write as _;
use std::path::PathBuf;
use std::process::ExitCode;

use basalt_types::asset_format::{Surface, ASSET_FORMATS, UNKNOWN_MIME};

fn generated_source() -> String {
    let mut out = String::new();
    out.push_str(
        "/**\n\
         * GENERATED FILE — do not edit.\n\
         *\n\
         * Source of truth: `crates/basalt-types/src/asset_format.rs`.\n\
         * Regenerate: `cargo run -p basalt-types --bin gen-asset-formats`\n\
         * Verify in CI: `bun run check:asset-formats`\n\
         */\n\n",
    );
    out.push_str(
        "export type AssetKind =\n  | \"image\"\n  | \"audio\"\n  | \"video\"\n  | \"pdf\"\n  | \"document\"\n  | \"other\";\n\n",
    );
    out.push_str("export type AssetSurface = \"in-app\" | \"system\";\n\n");
    out.push_str(
        "export interface AssetFormatEntry {\n  readonly kind: AssetKind;\n  readonly mime: string;\n  readonly surface: AssetSurface;\n}\n\n",
    );
    out.push_str("/** Every recognised extension, keyed by bare lowercase extension. */\n");
    out.push_str("export const ASSET_FORMATS: Readonly<Record<string, AssetFormatEntry>> = {\n");
    for row in ASSET_FORMATS {
        let _ = writeln!(
            out,
            "  \"{}\": {{ kind: \"{}\", mime: \"{}\", surface: \"{}\" }},",
            row.ext,
            row.kind.as_str(),
            row.mime,
            row.surface.as_str()
        );
    }
    out.push_str("};\n\n");
    out.push_str("/** MIME used when an extension is not in the table. */\n");
    let _ = writeln!(out, "export const UNKNOWN_MIME = \"{UNKNOWN_MIME}\";\n");
    out.push_str(
        "/** Extensions rendered by an in-app view, dot-prefixed, in table order. */\n\
         export const IN_APP_ASSET_EXTENSIONS: readonly string[] = [\n",
    );
    for row in ASSET_FORMATS {
        if row.surface == Surface::InApp {
            let _ = writeln!(out, "  \".{}\",", row.ext);
        }
    }
    out.push_str("];\n");
    out
}

fn target_path() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../packages/ui/src/lib/asset-formats.generated.ts")
}

fn main() -> ExitCode {
    let generated = generated_source();
    let path = target_path();

    if let Err(error) = std::fs::write(&path, &generated) {
        eprintln!("failed to write {}: {error}", path.display());
        return ExitCode::FAILURE;
    }
    println!("wrote {}", path.display());
    ExitCode::SUCCESS
}
