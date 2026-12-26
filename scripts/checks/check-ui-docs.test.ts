import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkUiDocs } from "./check-ui-docs";

const dirs: string[] = [];

const freshRoot = () => {
  const dir = mkdtempSync(join(tmpdir(), "ui-docs-"));
  dirs.push(dir);
  return dir;
};

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

function write(root: string, relative: string, content: string) {
  const full = join(root, relative);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}

const ADAPTER = "packages/ui/src/components/ui/toggle.tsx";
const SOURCE = 'export function Toggle() {}\nexport interface ToggleProps {}\n';
const DOC = "# Toggle adapter\n\n`packages/ui/src/components/ui/toggle.tsx` wraps Toggle.\n";

function seed(root: string, options: { doc?: boolean; row?: string; readme?: boolean } = {}) {
  write(root, ADAPTER, SOURCE);
  if (options.doc !== false) write(root, "docs/ui/adapters/toggle.md", DOC);
  if (options.readme !== false) {
    const row = options.row ?? "| toggle | Toggle, ToggleProps |";
    write(root, "docs/ui/adapters/README.md", ["| Adapter | Exports |", "| --- | --- |", row, ""].join("\n"));
  }
}

describe("check:ui-docs", () => {
  it("passes when every adapter has a doc, a row and real exports", () => {
    const root = freshRoot();
    seed(root);

    expect(checkUiDocs(root)).toEqual([]);
  });

  it("reports an adapter with no doc file", () => {
    const root = freshRoot();
    seed(root, { doc: false });

    expect(checkUiDocs(root)).toContainEqual(
      'MISSING_DOC: adapter "toggle" has no docs/ui/adapters/toggle.md',
    );
  });

  it("reports an adapter with no README row", () => {
    const root = freshRoot();
    seed(root, { row: "| other | Other |" });
    write(root, "packages/ui/src/components/ui/other.tsx", "export function Other() {}\n");
    write(root, "docs/ui/adapters/other.md", "# Other\n");

    expect(checkUiDocs(root)).toContainEqual(
      'MISSING_README_ROW: adapter "toggle" has no row in docs/ui/adapters/README.md',
    );
  });

  it("reports a README identifier the source does not export", () => {
    const root = freshRoot();
    seed(root, { row: "| toggle | Toggle, pressed |" });

    expect(checkUiDocs(root)).toContainEqual(
      'EXPORT_MISMATCH: README row "toggle" lists "pressed" but packages/ui/src/components/ui/toggle.tsx does not export it',
    );
  });

  it("reports a prose Exports cell instead of silently skipping it", () => {
    const root = freshRoot();
    seed(root, { row: "| toggle | pressed state and geometry |" });

    const problems = checkUiDocs(root);
    expect(problems.some((p) => p.startsWith("MALFORMED_EXPORTS_CELL"))).toBe(true);
  });

  it("reports a README row whose adapter source is gone", () => {
    const root = freshRoot();
    seed(root, { row: "| ghost | Ghost |" });

    expect(checkUiDocs(root)).toContainEqual(
      'DEAD_ADAPTER_ROW: README row "ghost" has no adapter module',
    );
  });

  it("reports a doc that cites an adapter path that does not exist", () => {
    const root = freshRoot();
    seed(root);
    write(
      root,
      "docs/ui/adapters/toggle.md",
      DOC + "See `packages/ui/src/components/ui/ghost.tsx`.\n",
    );

    expect(checkUiDocs(root)).toContainEqual(
      'DEAD_ADAPTER_PATH: docs/ui/adapters/toggle.md cites "packages/ui/src/components/ui/ghost.tsx" which does not exist',
    );
  });

  it("reads only the given --root, never the real tree", () => {
    const root = freshRoot();
    seed(root);

    expect(checkUiDocs(root)).toEqual([]);
    expect(checkUiDocs(join(root, "missing"))).toContainEqual(
      "MISSING_ADAPTERS: no adapter modules under packages/ui/src/components/ui",
    );
  });

  it("passes when zero adapter modules and zero stale docs remain", () => {
    const root = freshRoot();
    write(
      root,
      "packages/ui/src/components/ui/agent.ts",
      "export function createAgent() {}\n",
    );
    expect(checkUiDocs(root)).toEqual([]);
  });

  it("reports dead README rows even when zero adapters remain", () => {
    const root = freshRoot();
    write(
      root,
      "docs/ui/adapters/README.md",
      ["| Adapter | Exports |", "| --- | --- |", "| toggle | Toggle |", ""].join("\n"),
    );
    const problems = checkUiDocs(root);
    expect(problems).toContainEqual(
      'DEAD_ADAPTER_ROW: README row "toggle" has no adapter module',
    );
  });

  it("reports dead per-adapter docs even when zero adapters remain", () => {
    const root = freshRoot();
    write(root, "docs/ui/adapters/toggle.md", "# Toggle adapter\n");
    const problems = checkUiDocs(root);
    expect(problems).toContainEqual(
      "DEAD_ADAPTER_DOC: docs/ui/adapters/toggle.md has no adapter module",
    );
  });
});
