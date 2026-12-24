//! Emits the generated TypeScript copy of the canonical settings schema.
//!
//! `bun scripts/generate-settings-schema.ts` consumes stdout and writes
//! `packages/platform/src/generated/settings-schema.generated.ts`; `--check`
//! verifies the checked-in file is a clean reproduction. `cargo test -p
//! basalt-napi export_bindings` also refreshes the file through the shared
//! renderer so the existing `check:types` clean-diff gate covers it.

use std::io::Write;
use std::process::ExitCode;

use basalt_types::settings::SettingsSchema;

fn main() -> ExitCode {
    let rendered = SettingsSchema::render_typescript();
    if let Err(error) = std::io::stdout().write_all(rendered.as_bytes()) {
        eprintln!("failed to write settings schema: {error}");
        return ExitCode::FAILURE;
    }
    ExitCode::SUCCESS
}
