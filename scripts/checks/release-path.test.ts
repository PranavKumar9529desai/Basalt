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

  it("verifies both generated WASM artifacts in the one verify:wasm gate", () => {
    expect(steps(pkg.scripts["verify:wasm"] ?? "")).toEqual([
      "node crates/basalt-wasm/graph-wasm/verify.mjs",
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
