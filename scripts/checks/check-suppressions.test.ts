// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  checkSuppressions,
  isRuntimeLayerPath,
} from "./check-suppressions.mjs";

const tempDirs: string[] = [];

function makeFixture(
  files: Record<string, string>,
  ledger?: Record<string, number>,
): string {
  const dir = mkdtempSync(path.join(tmpdir(), "basalt-suppressions-"));
  tempDirs.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
  if (ledger !== undefined) {
    const ledgerPath = path.join(dir, "scripts/checks/suppressions.ledger.json");
    mkdirSync(path.dirname(ledgerPath), { recursive: true });
    writeFileSync(ledgerPath, `${JSON.stringify(ledger, null, 2)}\n`);
  }
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("check-suppressions", () => {
  it("classifies runtime layer paths accurately", () => {
    expect(isRuntimeLayerPath("packages/app-api/src/index.ts")).toBe(true);
    expect(
      isRuntimeLayerPath("apps/desktop/src/renderer/features/search/runtime.ts"),
    ).toBe(true);
    expect(
      isRuntimeLayerPath("apps/desktop/src/renderer/shared/app/createApp.ts"),
    ).toBe(true);
    expect(isRuntimeLayerPath("apps/desktop/src/renderer/app-shell/main.ts")).toBe(
      true,
    );
    expect(isRuntimeLayerPath("apps/desktop/src/core/addon.ts")).toBe(true);
    expect(isRuntimeLayerPath("packages/utils/src/pure.ts")).toBe(true);
    expect(
      isRuntimeLayerPath(
        "apps/desktop/src/renderer/features/bases/components/TableBody.tsx",
      ),
    ).toBe(false);
    expect(
      isRuntimeLayerPath("packages/ui/src/components/searchable-picker/Row.tsx"),
    ).toBe(false);
  });

  it("passes when reasoned suppressions match the ledger and no file-level disables exist in runtime layers", () => {
    const root = makeFixture(
      {
        "apps/desktop/src/core/addon.ts":
          "// oxlint-disable-next-line @typescript-eslint/no-require-imports -- .node addon loaded by path\n",
        "apps/desktop/src/renderer/features/bases/components/TableBody.tsx":
          "/* eslint-disable jsx-a11y/prefer-tag-over-role -- virtualized grid divs cannot be native table */\n",
      },
      {
        "apps/desktop/src/core/addon.ts": 1,
        "apps/desktop/src/renderer/features/bases/components/TableBody.tsx": 1,
      },
    );
    const result = checkSuppressions(root);
    expect(result.ok).toBe(true);
    expect(result.total).toBe(2);
    expect(result.fileLevelInRuntime).toEqual([]);
    expect(result.missingReasons).toEqual([]);
    expect(result.growth).toEqual([]);
  });

  it("fails on missing suppression reason", () => {
    const root = makeFixture(
      {
        "apps/desktop/src/renderer/features/bases/components/TableBody.tsx":
          "// oxlint-disable-next-line no-console\n",
      },
      {
        "apps/desktop/src/renderer/features/bases/components/TableBody.tsx": 1,
      },
    );
    const result = checkSuppressions(root);
    expect(result.ok).toBe(false);
    expect(result.missingReasons).toHaveLength(1);
  });

  it("bans file-level disables in runtime layers even when ledgered", () => {
    const root = makeFixture(
      {
        "packages/app-api/src/domain.ts":
          "/* eslint-disable no-console -- attempting to silence an entire runtime file */\n",
        "apps/desktop/src/renderer/features/search/runtime.ts":
          "// oxlint-disable basalt/no-mirror-store-fields -- attempting file-level bypass\n",
      },
      {
        "packages/app-api/src/domain.ts": 1,
        "apps/desktop/src/renderer/features/search/runtime.ts": 1,
      },
    );
    const result = checkSuppressions(root);
    expect(result.ok).toBe(false);
    expect(result.fileLevelInRuntime).toHaveLength(2);
  });

  it("fails when a ledgered file grows or an unlisted file adds a suppression", () => {
    const root = makeFixture(
      {
        "apps/desktop/src/core/addon.ts":
          "// oxlint-disable-next-line rule-a -- valid reason one\n" +
          "// oxlint-disable-next-line rule-b -- valid reason two\n",
        "packages/editor/src/new.ts":
          "// eslint-disable-next-line rule-c -- valid reason three\n",
      },
      {
        "apps/desktop/src/core/addon.ts": 1,
      },
    );
    const result = checkSuppressions(root);
    expect(result.ok).toBe(false);
    expect(result.growth).toEqual([
      "apps/desktop/src/core/addon.ts: 1 -> 2",
      "packages/editor/src/new.ts: 0 -> 1",
    ]);
    expect(result.totalGrew).toBe(true);
  });

  it("allows shrinking below the ledger without failing", () => {
    const root = makeFixture(
      {
        "apps/desktop/src/core/addon.ts": "export const clean = true;\n",
      },
      {
        "apps/desktop/src/core/addon.ts": 2,
      },
    );
    const result = checkSuppressions(root);
    expect(result.ok).toBe(true);
    expect(result.total).toBe(0);
    expect(result.baselineTotal).toBe(2);
  });
});
