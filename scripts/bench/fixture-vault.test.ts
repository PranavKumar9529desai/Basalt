import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  generateFixtureVault,
  noteContent,
  noteName,
  serializeManifest,
} from "./fixture-vault";

const dirs: string[] = [];
const freshDir = (prefix: string) => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
};

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe("deterministic fixture vault", () => {
  it("writes identical bytes and an identical manifest into two fresh directories", () => {
    const a = freshDir("ei-vault-a-");
    const b = freshDir("ei-vault-b-");
    const manifestA = generateFixtureVault(a, 8);
    const manifestB = generateFixtureVault(b, 8);

    expect(serializeManifest(manifestA)).toBe(serializeManifest(manifestB));
    expect(manifestA.noteCount).toBe(8);
    expect(manifestA.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(readdirSync(a).filter((f) => f.endsWith(".md"))).toEqual(
      readdirSync(b).filter((f) => f.endsWith(".md")),
    );
    for (let i = 0; i < 8; i++) {
      expect(readFileSync(join(a, noteName(i)))).toEqual(readFileSync(join(b, noteName(i))));
      expect(noteContent(i, 8)).toBe(readFileSync(join(a, noteName(i)), "utf8"));
    }
  });

  it("is idempotent when regenerated in place", () => {
    const dir = freshDir("ei-vault-repeat-");
    const first = generateFixtureVault(dir, 4);
    writeFileSync(join(dir, noteName(0)), "stale\n");
    const second = generateFixtureVault(dir, 4);
    expect(serializeManifest(second)).toBe(serializeManifest(first));
    expect(readFileSync(join(dir, noteName(0)), "utf8")).toBe(noteContent(0, 4));
  });

  it("changes the manifest when the fixture set changes", () => {
    const a = freshDir("ei-vault-count-a-");
    const b = freshDir("ei-vault-count-b-");
    expect(generateFixtureVault(a, 4).sha256).not.toBe(generateFixtureVault(b, 5).sha256);
  });
});
