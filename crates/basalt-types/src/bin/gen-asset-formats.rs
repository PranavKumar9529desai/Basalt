//! Generates the TypeScript copy of the vault format table.
//!
//! `packages/*` must never import host (layer rule), so they cannot read the
//! table over IPC. Instead the table is emitted as a checked-in TypeScript
//! module in `packages/utils` (the lowest package layer, which `packages/ui`
//! already depends on), and drift is detected by `bun run check:asset-formats`,
//! which regenerates, formats, and diffs.
//!
//! ```text
//! cargo run -p basalt-types --bin gen-asset-formats
//! ```

use std::fmt::Write as _;
use std::path::PathBuf;
use std::process::ExitCode;

use basalt_types::asset_format::{
    AssetKind, LeafExtensionKind, Surface, VaultCapabilities, ASSET_FORMATS, COMPOUND_FORMATS,
    UNKNOWN_MIME,
};

fn caps_literal(caps: VaultCapabilities) -> String {
    format!(
        "{{ inGraph: {}, inSwitcher: {}, inLinkSuggest: {}, inFulltext: {} }}",
        caps.in_graph(),
        caps.in_switcher(),
        caps.in_link_suggest(),
        caps.in_fulltext()
    )
}

fn generated_source() -> String {
    let mut out = String::new();
    out.push_str(
        "/**\n\
         * GENERATED FILE — do not edit.\n\
         *\n\
         * Source of truth: `crates/basalt-types/src/asset_format.rs` (the vault format table).\n\
         * Regenerate: `cargo run -p basalt-types --bin gen-asset-formats`\n\
         * Verify in CI: `bun run check:asset-formats`\n\
         */\n\n",
    );
    out.push_str(
        "export type AssetKind =\n  | \"image\"\n  | \"audio\"\n  | \"video\"\n  | \"pdf\"\n  | \"document\"\n  | \"other\";\n\n",
    );
    out.push_str("export type AssetSurface = \"in-app\" | \"system\";\n\n");
    out.push_str(
        "export type LeafExtensionKind =\n  | \"markdown\"\n  | \"canvas\"\n  | \"drawing\"\n  | \"kanban\"\n  | \"calendar\"\n  | \"bases\";\n\n",
    );
    out.push_str("/** A leaf kind that owns file extensions (`bases` has no `DocumentKind`). */\n");
    out.push_str("export type ExtensionLeafKind = LeafExtensionKind;\n\n");
    out.push_str(
        "export interface VaultCapabilities {\n  readonly inGraph: boolean;\n  readonly inSwitcher: boolean;\n  readonly inLinkSuggest: boolean;\n  readonly inFulltext: boolean;\n}\n\n",
    );
    out.push_str(
        "export interface AssetFormatEntry {\n  readonly kind: AssetKind;\n  readonly mime: string;\n  readonly surface: AssetSurface;\n  readonly leafKind: LeafExtensionKind | null;\n  readonly capabilities: VaultCapabilities;\n}\n\n",
    );
    out.push_str("/** Every recognised single extension, keyed by bare lowercase extension. */\n");
    out.push_str("export const ASSET_FORMATS: Readonly<Record<string, AssetFormatEntry>> = {\n");
    for row in ASSET_FORMATS {
        let leaf = row
            .leaf_kind
            .map_or("null".to_string(), |kind| format!("\"{}\"", kind.as_str()));
        let _ = writeln!(
            out,
            "  \"{}\": {{ kind: \"{}\", mime: \"{}\", surface: \"{}\", leafKind: {}, capabilities: {} }},",
            row.ext,
            row.kind.as_str(),
            row.mime,
            row.surface.as_str(),
            leaf,
            caps_literal(row.capabilities)
        );
    }
    out.push_str("};\n\n");

    out.push_str(
        "export interface CompoundFormatEntry {\n  readonly suffix: string;\n  readonly kind: AssetKind;\n  readonly mime: string;\n  readonly surface: AssetSurface;\n  readonly leafKind: LeafExtensionKind;\n  readonly capabilities: VaultCapabilities;\n}\n\n",
    );
    out.push_str(
        "/** Compound leaf suffixes, longest-first so `.excalidraw.md` wins over `.md`. */\n",
    );
    out.push_str("export const VAULT_COMPOUND_FORMATS: readonly CompoundFormatEntry[] = [\n");
    for row in COMPOUND_FORMATS {
        let _ = writeln!(
            out,
            "  {{ suffix: \"{}\", kind: \"{}\", mime: \"{}\", surface: \"{}\", leafKind: \"{}\", capabilities: {} }},",
            row.suffix,
            row.kind.as_str(),
            row.mime,
            row.surface.as_str(),
            row.leaf_kind.as_str(),
            caps_literal(row.capabilities)
        );
    }
    out.push_str("];\n\n");

    out.push_str("/** MIME used when an extension is not in the table. */\n");
    let _ = writeln!(out, "export const UNKNOWN_MIME = \"{UNKNOWN_MIME}\";\n");

    // The asset leaf claims in-app formats no other leaf owns.
    out.push_str(
        "/** In-app asset extensions (no leaf owns them), dot-prefixed, in table order. */\n\
         export const IN_APP_ASSET_EXTENSIONS: readonly string[] = [\n",
    );
    for row in ASSET_FORMATS {
        if row.surface == Surface::InApp && row.leaf_kind.is_none() {
            let _ = writeln!(out, "  \".{}\",", row.ext);
        }
    }
    out.push_str("];\n\n");

    // LEAF_EXTENSIONS: compounds (longest-first) then singles (shortest-first).
    out.push_str("/**\n");
    out.push_str(" * The extension → leaf-kind contract, generated from the vault format table.\n");
    out.push_str(
        " * Order is longest-first where a kind has compound extensions: consumers that\n",
    );
    out.push_str(" * match greedily must prefer `.excalidraw.md` over `.excalidraw`.\n");
    out.push_str(" */\n");
    out.push_str("export const LEAF_EXTENSIONS = {\n");
    for kind in LeafExtensionKind::ALL {
        let mut exts: Vec<String> = COMPOUND_FORMATS
            .iter()
            .filter(|row| row.leaf_kind == kind)
            .map(|row| row.suffix.to_string())
            .collect();
        let mut singles: Vec<&str> = ASSET_FORMATS
            .iter()
            .filter(|row| row.leaf_kind == Some(kind))
            .map(|row| row.ext)
            .collect();
        singles.sort_by(|a, b| a.len().cmp(&b.len()).then_with(|| a.cmp(b)));
        exts.extend(singles.into_iter().map(|ext| format!(".{ext}")));
        let joined = exts
            .iter()
            .map(|ext| format!("\"{ext}\""))
            .collect::<Vec<_>>()
            .join(", ");
        let _ = writeln!(out, "  {}: [{}],", kind.as_str(), joined);
    }
    out.push_str("} as const;\n\n");

    // LEAF_SUFFIXES: compounds first, then leaf singles longest-first.
    out.push_str("/** Every leaf suffix, longest-first (compounds before singles). */\n");
    out.push_str("export const LEAF_SUFFIXES: readonly string[] = [\n");
    for row in COMPOUND_FORMATS {
        let _ = writeln!(out, "  \"{}\",", row.suffix);
    }
    let mut leaf_singles: Vec<&str> = ASSET_FORMATS
        .iter()
        .filter(|row| row.leaf_kind.is_some())
        .map(|row| row.ext)
        .collect();
    leaf_singles.sort_by(|a, b| b.len().cmp(&a.len()).then_with(|| a.cmp(b)));
    for ext in leaf_singles {
        let _ = writeln!(out, "  \".{ext}\",");
    }
    out.push_str("];\n\n");

    // IN_GRAPH_SUFFIXES: every suffix whose row enters the graph — the
    // generated basis for `isNotePath` (Rust: `capabilities.in_graph()`).
    out.push_str(
        "/** Suffixes whose format row is in-graph, longest-first (compounds first). */\n",
    );
    out.push_str("export const IN_GRAPH_SUFFIXES: readonly string[] = [\n");
    for row in COMPOUND_FORMATS {
        if row.capabilities.in_graph() {
            let _ = writeln!(out, "  \"{}\",", row.suffix);
        }
    }
    let mut graph_singles: Vec<&str> = ASSET_FORMATS
        .iter()
        .filter(|row| row.capabilities.in_graph())
        .map(|row| row.ext)
        .collect();
    graph_singles.sort_by(|a, b| b.len().cmp(&a.len()).then_with(|| a.cmp(b)));
    for ext in graph_singles {
        let _ = writeln!(out, "  \".{ext}\",");
    }
    out.push_str("];\n\n");

    // OFFICE_DOC_EXTENSIONS: non-leaf `document` rows with full-text but no
    // graph membership (Rust: `is_office_doc_path`).
    out.push_str(
        "/** Office/OpenDocument extensions (non-leaf document rows, full-text only). */\n",
    );
    out.push_str("export const OFFICE_DOC_EXTENSIONS: readonly string[] = [\n");
    for row in ASSET_FORMATS {
        if row.kind == AssetKind::Document
            && row.leaf_kind.is_none()
            && row.capabilities.in_fulltext()
            && !row.capabilities.in_graph()
        {
            let _ = writeln!(out, "  \"{}\",", row.ext);
        }
    }
    out.push_str("];\n");
    out
}

fn target_path() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../packages/utils/src/asset-formats.generated.ts")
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
