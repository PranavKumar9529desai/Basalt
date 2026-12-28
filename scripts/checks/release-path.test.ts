import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

interface PackageScripts {
  scripts: Record<string, string>;
}

const pkg = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
) as PackageScripts;

const steps = (command: string): string[] =>
  command
    .split("&&")
    .map((step) => step.trim())
    .filter(Boolean);

describe("canonical release command", () => {
  it("runs gates first, then the one packaging build, in that order", () => {
    expect(steps(pkg.scripts.release ?? "")).toEqual([
      "bun run check:release",
      "bun run build:app",
    ]);
  });

  it("gates typecheck and every generated input before touching the tree", () => {
    const gates = pkg.scripts["check:release"] ?? "";
    for (const gate of [
      "bun run --cwd apps/desktop typecheck",
      "bun run check:command-ids",
      "bun run check:asset-formats",
      "bun run verify:wasm",
      "bun run check:api-surface",
    ]) {
      expect(gates).toContain(gate);
    }
  });

  it("verifies the generated frontmatter WASM artifact in the one verify:wasm gate", () => {
    expect(steps(pkg.scripts["verify:wasm"] ?? "")).toEqual([
      "node crates/basalt-wasm/frontmatter-wasm/verify.mjs",
    ]);
  });

  it("routes stock production through the minified host build, never bench or debug", () => {
    const release = pkg.scripts.release ?? "";
    expect(release).not.toContain("bench");
    expect(release).not.toContain("debug");
    expect(pkg.scripts["build:app"]).toContain("build:host:prod");
    expect(pkg.scripts["build:app"]).not.toContain("bench");
    expect(pkg.scripts["build:app"]).not.toContain("debug");
  });
});

const installer = readFileSync(
  new URL("../build/install-local.sh", import.meta.url),
  "utf8",
);

describe("local installer consumes only the freshly packaged tree", () => {
  it("rebuilds and repackages from current source before installing", () => {
    expect(installer).toContain("bun run release");
  });

  it("discards the previous tree first so a failed build cannot install a stale one", () => {
    const discard = 'rm -rf "$UNPACKED"';
    const releaseStep = installer.match(/^bun run release$/m);
    expect(installer).toContain(discard);
    expect(releaseStep).not.toBeNull();
    expect(installer.indexOf(discard)).toBeLessThan(releaseStep!.index!);
  });

  it("installs the unpacked tree by default with no alternative installer path", () => {
    expect(installer).toContain(
      "UNPACKED=apps/desktop/dist-packages/linux-unpacked",
    );
    expect(installer).toContain('cp -a "$UNPACKED" "$APP_DIR/app"');
    expect(installer).not.toContain("--appimage");
    expect(installer).not.toContain("--build");
  });
});

const readme = readFileSync(
  new URL("../../README.md", import.meta.url),
  "utf8",
);
const releaseDocUrl = new URL(
  "../../docs/conventions/release-path.md",
  import.meta.url,
);
const releaseDoc = existsSync(releaseDocUrl)
  ? readFileSync(releaseDocUrl, "utf8")
  : "";

describe("documented build/install path", () => {
  it("names the one canonical command in the README and the conventions doc", () => {
    expect(readme).toContain("bun run install:local");
    expect(releaseDoc).toContain("bun run install:local");
  });

  it("advertises no non-packaging or bench path as a way to install", () => {
    for (const stale of [
      "bun run build:app",
      "bun run build:bench",
      "bun run build:debug:quick",
      "install:local --build",
      "install:local --appimage",
    ]) {
      expect(readme).not.toContain(stale);
      expect(releaseDoc).not.toContain(stale);
    }
  });

  it("records the gates that keep generated inputs and types current", () => {
    for (const gate of [
      "typecheck",
      "check:command-ids",
      "check:asset-formats",
      "verify:wasm",
      "check:api-surface",
    ]) {
      expect(releaseDoc).toContain(gate);
    }
  });
});

const ciWorkflow = readFileSync(
  new URL("../../.github/workflows/ci.yml", import.meta.url),
  "utf8",
);
const releaseWorkflow = readFileSync(
  new URL("../../.github/workflows/release.yml", import.meta.url),
  "utf8",
);
const rustToolchain = readFileSync(
  new URL("../../rust-toolchain.toml", import.meta.url),
  "utf8",
);
const pinnedChannel = /^channel = "([^"]+)"/m.exec(rustToolchain)?.[1];

describe("release workflow gating", () => {
  it("runs a blocking verification job before any platform build", () => {
    expect(releaseWorkflow).toMatch(/^  verify:/m);
    const verifyBlock = releaseWorkflow.split(/^  create-release:/m)[0] ?? "";
    for (const gate of [
      "bun run lint",
      "bun run --cwd apps/desktop typecheck",
      "cargo clippy --workspace --all-targets -- -D warnings",
      "cargo fmt --all -- --check",
      "bun run test:full",
    ]) {
      expect(verifyBlock).toContain(gate);
    }
    expect(releaseWorkflow).toMatch(/needs:\s*\[[^\]]*\bverify\b[^\]]*\]/);
  });

  it("pins one Rust toolchain channel from rust-toolchain.toml across CI and release", () => {
    expect(pinnedChannel).toMatch(/^\d+\.\d+\.\d+$/);
    for (const workflow of [ciWorkflow, releaseWorkflow]) {
      expect(workflow).not.toContain("dtolnay/rust-toolchain@stable");
      expect(workflow).toContain("rust-toolchain.toml");
      expect(workflow).toContain(
        "toolchain: ${{ steps.rust-toolchain.outputs.channel }}",
      );
    }
    expect(ciWorkflow).not.toContain(`toolchain: "${pinnedChannel}"`);
  });

  it("wires format:check and cargo fmt checks into CI while keeping lint independent", () => {
    expect(pkg.scripts["format:check"]).toBe("oxfmt --check");
    expect(ciWorkflow).toContain("bun run format:check");
    expect(ciWorkflow).toContain("cargo fmt --all -- --check");
  });
});

describe("read-only lint generated-artifact checks", () => {
  it("runs command-id generation in --check mode", () => {
    expect(pkg.scripts["check:command-ids"]).toContain(
      "bun scripts/checks/gen-command-ids.ts --check",
    );
    expect(pkg.scripts["check:command-ids"]).not.toContain("git diff");
  });

  it("verifies frontmatter WASM freshness in a temp mirror without overwriting by default", () => {
    const checkScript = readFileSync(
      new URL("../build/check-frontmatter-wasm.sh", import.meta.url),
      "utf8",
    );
    expect(checkScript).toContain("TEMP_ROOT");
    expect(checkScript).toContain("mktemp -d");
    expect(checkScript).toContain("--write");
    expect(checkScript).toContain("tracked artifact was not modified");
  });

  it("keeps dead check:size and lint:typed scripts removed", () => {
    expect(pkg.scripts["check:size"]).toBeUndefined();
    expect(pkg.scripts["lint:typed"]).toBeUndefined();
  });
});

describe("git hooks hardening", () => {
  const preCommit = readFileSync(
    new URL("../../.githooks/pre-commit", import.meta.url),
    "utf8",
  );
  const prePush = readFileSync(
    new URL("../../.githooks/pre-push", import.meta.url),
    "utf8",
  );
  const commitMsg = readFileSync(
    new URL("../../.githooks/commit-msg", import.meta.url),
    "utf8",
  );

  it("covers all script extensions in pre-commit and tolerates unmatched globs", () => {
    expect(preCommit).toContain("*.cjs");
    expect(preCommit).toContain("*.mts");
    expect(preCommit).toContain("*.cts");
    expect(preCommit).toContain("--no-error-on-unmatched-pattern");
  });

  it("gates pre-push install on dependency changes or missing node_modules", () => {
    expect(prePush).toContain("bun install --frozen-lockfile");
    expect(prePush).toContain("node_modules");
    expect(prePush).toContain("bun.lock");
    expect(prePush).toContain("package.json");
  });

  it("validates conventional commit subjects and bans Co-Authored-By trailers", () => {
    expect(commitMsg).toContain("feat|fix|refactor|chore|docs|style|perf|test|ci|build");
    expect(commitMsg.toLowerCase()).toContain("co-authored-by");
  });
});
