import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  collectStaticProvenance,
  devAddonCandidates,
  FRONTMATTER_WASM_RELATIVE,
  frontmatterWasmPath,
  readFileProvenance,
  readGitProvenance,
  readLoadedAddonFromLog,
  readRustToolchainPin,
  readRustWasmTargetStatus,
  readWasmProvenance,
  resolveAddonProvenance,
} from "./instance";

describe("agent doctor provenance", () => {
  let worktree: string;

  beforeEach(() => {
    worktree = fs.mkdtempSync(path.join(os.tmpdir(), "basalt-provenance-test-"));
  });

  afterEach(() => {
    fs.rmSync(worktree, { recursive: true, force: true });
  });

  it("reports clean and dirty git HEAD provenance", () => {
    execFileSync("git", ["init"], { cwd: worktree, stdio: "ignore" });
    execFileSync("git", ["config", "user.email", "test@test.com"], { cwd: worktree, stdio: "ignore" });
    execFileSync("git", ["config", "user.name", "Test"], { cwd: worktree, stdio: "ignore" });
    fs.writeFileSync(path.join(worktree, "file.txt"), "hello\n");
    execFileSync("git", ["add", "file.txt"], { cwd: worktree, stdio: "ignore" });
    execFileSync("git", ["commit", "-m", "init"], { cwd: worktree, stdio: "ignore" });

    const clean = readGitProvenance(worktree);
    expect(clean.head).toMatch(/^[0-9a-f]{40}$/);
    expect(clean.dirty).toBe(false);
    expect(clean.changes).toEqual([]);

    fs.writeFileSync(path.join(worktree, "file.txt"), "changed\n");
    const dirty = readGitProvenance(worktree);
    expect(dirty.dirty).toBe(true);
    expect(dirty.changes.some((line) => line.includes("file.txt"))).toBe(true);
  });

  it("returns null/error provenance for a non-git directory", () => {
    const provenance = readGitProvenance(worktree);
    expect(provenance.head).toBeNull();
    expect(provenance.error).toBeTruthy();
  });

  it("hashes artifact bytes", () => {
    const file = path.join(worktree, "artifact.bin");
    fs.writeFileSync(file, "bytes");
    const provenance = readFileProvenance(file);
    expect(provenance.exists).toBe(true);
    expect(provenance.bytes).toBe(5);
    expect(provenance.sha256).toBe(
      createHash("sha256").update("bytes").digest("hex"),
    );
    expect(readFileProvenance(path.join(worktree, "missing")).exists).toBe(false);
  });

  it("prefers the addon path logged by the running core, else newest build", () => {
    const log = path.join(worktree, "instance.log");
    fs.writeFileSync(log, "[Core] addon /tmp/one.node\n[Core] addon /tmp/two.node\n");
    expect(readLoadedAddonFromLog(log)).toBe("/tmp/two.node");
    expect(resolveAddonProvenance(worktree, log)).toEqual({
      path: "/tmp/two.node",
      source: "log",
    });

    const debug = path.join(worktree, "target", "debug", "libbasalt.node");
    const release = path.join(worktree, "target", "release", "libbasalt.node");
    fs.mkdirSync(path.dirname(debug), { recursive: true });
    fs.mkdirSync(path.dirname(release), { recursive: true });
    fs.writeFileSync(debug, "debug");
    fs.writeFileSync(release, "release");
    fs.utimesSync(debug, new Date(10_000), new Date(10_000));
    fs.utimesSync(release, new Date(20_000), new Date(20_000));
    expect(devAddonCandidates(worktree)).toContain(debug);
    expect(resolveAddonProvenance(worktree)).toEqual({ path: release, source: "worktree" });
  });

  it("hashes frontmatter.wasm and flags it stale when a Rust source is newer", () => {
    const wasm = frontmatterWasmPath(worktree);
    fs.mkdirSync(path.dirname(wasm), { recursive: true });
    fs.writeFileSync(wasm, "wasm-bytes");
    fs.utimesSync(wasm, new Date(20_000), new Date(20_000));

    const rustSource = path.join(worktree, "crates", "basalt-wasm", "frontmatter-wasm", "src", "lib.rs");
    fs.mkdirSync(path.dirname(rustSource), { recursive: true });
    fs.writeFileSync(rustSource, "fn main() {}");
    fs.utimesSync(rustSource, new Date(10_000), new Date(10_000));
    const fresh = readWasmProvenance(worktree);
    expect(fresh.exists).toBe(true);
    expect(fresh.sha256).toBe(createHash("sha256").update("wasm-bytes").digest("hex"));
    expect(fresh.stale).toBe(false);

    fs.utimesSync(rustSource, new Date(30_000), new Date(30_000));
    const stale = readWasmProvenance(worktree);
    expect(stale.stale).toBe(true);
    expect(stale.newestSource?.path).toBe(rustSource);
    expect(FRONTMATTER_WASM_RELATIVE).toContain("frontmatter.wasm");
  });

  it("reads the pinned Toolchain and checks the installed wasm target", () => {
    fs.writeFileSync(
      path.join(worktree, "rust-toolchain.toml"),
      '[toolchain]\nchannel = "1.101.0"\ntargets = ["wasm32-unknown-unknown"]\n',
    );
    expect(readRustToolchainPin(worktree)).toEqual({
      channel: "1.101.0",
      targets: ["wasm32-unknown-unknown"],
    });
    let seen: { command: string; args: string[] } | null = null;
    const available = readRustWasmTargetStatus(worktree, {
      runner: (command, args) => {
        seen = { command, args };
        return "wasm32-unknown-unknown\nx86_64-unknown-linux-gnu\n";
      },
    });
    expect(seen).toEqual({
      command: "rustup",
      args: ["target", "list", "--installed", "--toolchain", "1.101.0"],
    });
    expect(available.available).toBe(true);
    expect(available.toolchain).toBe("1.101.0");

    const missing = readRustWasmTargetStatus(worktree, {
      runner: () => "x86_64-unknown-linux-gnu\n",
    });
    expect(missing.available).toBe(false);
    expect(missing.detail).toContain("rustup target add wasm32-unknown-unknown");
  });

  it("collects combined static provenance for doctor", () => {
    const wasm = frontmatterWasmPath(worktree);
    fs.mkdirSync(path.dirname(wasm), { recursive: true });
    fs.writeFileSync(wasm, "wasm");
    const provenance = collectStaticProvenance(worktree, {
      runner: () => "wasm32-unknown-unknown\n",
    });
    expect(provenance.worktree).toBe(worktree);
    expect(provenance.git.head).toBeNull();
    expect(provenance.wasm.exists).toBe(true);
    expect(provenance.rustWasmTarget.available).toBe(true);
    expect(provenance.addon.source).toBe("none");
  });
});
