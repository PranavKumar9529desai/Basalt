// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { findRawFsMutations, LEGACY_EXCEPTIONS } from "./check-rust-write-lane.mjs";

const tempDirs: string[] = [];

function makeFixture(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), "rust-write-lane-"));
  tempDirs.push(dir);
  for (const [relative, content] of Object.entries(files)) {
    const full = path.join(dir, relative);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("check-rust-write-lane", () => {
  it("no longer exempts structural note/folder/attachment move callers", () => {
    for (const file of [
      "crates/basalt-napi/src/commands/notes/rename.rs",
      "crates/basalt-napi/src/commands/notes/rename_attachments.rs",
      "crates/basalt-napi/src/commands/folders/rename.rs",
      "crates/basalt-napi/src/commands/folders/move.rs",
    ]) {
      expect(LEGACY_EXCEPTIONS.has(file), file).toBe(false);
    }
    expect(
      LEGACY_EXCEPTIONS.get("crates/basalt-napi/src/commands/dev.rs"),
    ).toBeTruthy();
    expect(
      LEGACY_EXCEPTIONS.get("crates/basalt-napi/src/core/config.rs"),
    ).toBeTruthy();
  });

  it("flags raw mutations in production source but not comments, strings, tests or the lane", () => {
    const root = makeFixture({
      "crates/basalt-napi/src/commands/notes/rename.rs":
        "fn f() { std::fs::rename(a, b); }\n",
      "crates/basalt-napi/src/commands/notes/commented.rs":
        'fn f() { // std::fs::remove_file(a);\n    let _ = "std::fs::write(a, b)";\n}\n',
      "crates/basalt-napi/src/commands/notes/rename_tests.rs":
        "fn t() { std::fs::write(a, b); }\n",
      "crates/basalt-napi/src/core/write_lane.rs":
        "fn l() { std::fs::rename(a, b); std::fs::write(a, b); std::fs::remove_file(a); }\n",
      "crates/basalt-napi/src/core/write_lane/structural/tree.rs":
        "fn t() { std::fs::rename(a, b); }\n",
    });

    const violations = findRawFsMutations(root);
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({
      file: "crates/basalt-napi/src/commands/notes/rename.rs",
      api: "std::fs::rename",
    });
  });

  it("honors documented non-vault legacy exceptions", () => {
    const root = makeFixture({
      "crates/basalt-napi/src/commands/dev.rs":
        "fn d() { std::fs::write(a, b); }\n",
      "crates/basalt-napi/src/core/config.rs":
        "fn c() { std::fs::rename(a, b); }\n",
    });
    expect(findRawFsMutations(root)).toEqual([]);
  });
});
