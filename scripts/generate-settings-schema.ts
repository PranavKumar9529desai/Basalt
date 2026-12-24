/**
 * Generate the TypeScript copy of the canonical Rust settings schema.
 *
 * Source of truth: `crates/basalt-types/src/settings.rs` (`SettingsSchema`).
 * The Rust binary prints the generated module; this script owns the target
 * path and clean-diff verification:
 *
 *   bun scripts/generate-settings-schema.ts          # write the file
 *   bun scripts/generate-settings-schema.ts --check  # fail if it drifted
 *
 * Integration wiring (stage 1 follow-up, outside this ticket): run `--check`
 * from `check:types` / lint alongside the other generated-contract gates. The
 * `basalt-napi` `export_bindings` test already rewrites the same file so
 * `bun run check:types` catches drift today (`git diff --exit-code --
 * packages/platform/src/generated`).
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const target = path.join(
  root,
  "packages/platform/src/generated/settings-schema.generated.ts",
);
const check = process.argv.includes("--check");
const cargo = process.env.BASALT_CARGO ?? "cargo";

const result = spawnSync(
  cargo,
  ["run", "-q", "-p", "basalt-types", "--bin", "gen-settings-schema"],
  { cwd: root, encoding: "utf8" },
);
if (result.error) {
  console.error(
    `generate:settings-schema: failed to run ${cargo}: ${result.error.message}`,
  );
  process.exit(1);
}
if (result.status !== 0) {
  process.stderr.write(result.stderr ?? "");
  console.error(
    `generate:settings-schema: ${cargo} exited with ${result.status}`,
  );
  process.exit(1);
}

const generated = result.stdout;
const current = existsSync(target) ? readFileSync(target, "utf8") : "";

if (check) {
  if (current !== generated) {
    console.error(
      `generate:settings-schema: ${path.relative(root, target)} is out of date.\n` +
        "Run `bun scripts/generate-settings-schema.ts` and commit the result.",
    );
    process.exit(1);
  }
  console.log("generate:settings-schema: clean");
} else {
  writeFileSync(target, generated);
  console.log(`generate:settings-schema: wrote ${path.relative(root, target)}`);
}
