import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SCRIPT = join(ROOT, "scripts/checks/check-ui-contract.mjs");
const dirs: string[] = [];

const freshRoot = () => {
  const dir = mkdtempSync(join(tmpdir(), "ui-contract-"));
  dirs.push(dir);
  return dir;
};

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

function writeFixture(root: string, relative: string, content: string) {
  const full = join(root, relative);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}

function run(root: string) {
  return spawnSync(process.execPath, [SCRIPT, "--root", root], {
    cwd: ROOT,
    encoding: "utf8",
  });
}

describe("check-ui-contract", () => {
  it("passes on an empty fixture root", () => {
    expect(run(freshRoot()).status).toBe(0);
  });

  it("fails when the deleted PaneFilterInput file reappears", () => {
    const root = freshRoot();
    writeFixture(root, "packages/ui/src/components/pane-filter-input.tsx", "export const x = 1;\n");

    const result = run(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("DELETED_MODULE_STILL_EXISTS");
    expect(result.stderr).toContain("pane-filter-input.tsx");
  });

  it("fails when the deleted filterable-picker directory reappears", () => {
    const root = freshRoot();
    writeFixture(root, "packages/ui/src/components/filterable-picker/index.ts", "export {};\n");

    const result = run(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("DELETED_MODULE_STILL_EXISTS");
    expect(result.stderr).toContain("filterable-picker");
  });

  it("fails when the deleted prompt nodeDom renderer reappears", () => {
    const root = freshRoot();
    writeFixture(
      root,
      "packages/ui/src/components/prompt/nodeDom.ts",
      "export const renderReactNode = () => {};\n",
    );

    const result = run(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("DELETED_MODULE_STILL_EXISTS");
    expect(result.stderr).toContain("nodeDom.ts");
  });

  it("fails when the deleted prompt glyph wrapper reappears", () => {
    const root = freshRoot();
    writeFixture(
      root,
      "packages/ui/src/components/prompt/glyphDom.ts",
      "export const createGlyphSvg = () => null;\n",
    );

    const result = run(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("DELETED_MODULE_STILL_EXISTS");
    expect(result.stderr).toContain("glyphDom.ts");
  });

  it("fails when the deleted custom promptVirtualizer reappears", () => {
    const root = freshRoot();
    writeFixture(
      root,
      "packages/ui/src/lib/promptVirtualizer.ts",
      "export class PromptVirtualizer {}\n",
    );

    const result = run(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("DELETED_MODULE_STILL_EXISTS");
    expect(result.stderr).toContain("promptVirtualizer.ts");
  });


  it("fails when a deleted legacy bridge module reappears", () => {
    const root = freshRoot();
    writeFixture(
      root,
      "apps/desktop/src/renderer/app-shell/legacyViewBridge.ts",
      "export {};\n",
    );
    const result = run(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("DELETED_MODULE_STILL_EXISTS");
    expect(result.stderr).toContain("legacyViewBridge.ts");
  });

  it("fails when the removed @workspace/views package reappears", () => {
    const root = freshRoot();
    writeFixture(root, "packages/views/src/index.ts", "export {};\n");
    const result = run(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("DELETED_MODULE_STILL_EXISTS");
    expect(result.stderr).toContain("packages/views");
  });

  it("fails when first-party source imports React or JSX outside the vendor allowlist", () => {
    const root = freshRoot();
    writeFixture(
      root,
      "apps/desktop/src/renderer/features/notes/Note.ts",
      'import { useState } from "react";\nexport const useNote = useState;\n',
    );
    const reactResult = run(root);
    expect(reactResult.status).toBe(1);
    expect(reactResult.stderr).toContain("FIRST_PARTY_REACT");

    const jsxRoot = freshRoot();
    writeFixture(
      jsxRoot,
      "apps/desktop/src/renderer/features/notes/Note.tsx",
      "export const Note = () => <div />;\n",
    );
    const jsxResult = run(jsxRoot);
    expect(jsxResult.status).toBe(1);
    expect(jsxResult.stderr).toContain("FIRST_PARTY_JSX");

    const pkgRoot = freshRoot();
    writeFixture(
      pkgRoot,
      "packages/ui/src/lib/reducedMotion.ts",
      'import { useSyncExternalStore } from "react";\nexport const hook = useSyncExternalStore;\n',
    );
    const pkgResult = run(pkgRoot);
    expect(pkgResult.status).toBe(1);
    expect(pkgResult.stderr).toContain("FIRST_PARTY_REACT");
  });

  it("allows React/JSX only in the vendor islands and host escape root", () => {
    const root = freshRoot();
    for (const [rel, source] of [
      [
        "apps/desktop/src/renderer/features/canvas/components/CanvasView.tsx",
        'import { useState } from "react";\nexport const View = () => <div />;\n',
      ],
      [
        "apps/desktop/src/renderer/features/drawing/components/DrawingView.tsx",
        'import { useState } from "react";\nexport const View = () => <div />;\n',
      ],
      [
        "apps/desktop/src/renderer/app-shell/vendorEscapeRoot.tsx",
        'import { useState } from "react";\nexport const Root = () => <div />;\n',
      ],
    ]) {
      writeFixture(root, rel, source);
    }
    expect(run(root).status).toBe(0);
  });

  it("fails when first-party source references removed legacy service-locator symbols", () => {
    for (const symbol of [
      "LegacyViewBridge",
      "getViewServices",
      "getViewEndpoints",
      "getSharedEndpoints",
      "getBootEndpoints",
      "useViewServices",
    ]) {
      const fixture = freshRoot();
      writeFixture(
        fixture,
        "apps/desktop/src/renderer/shared/legacy.ts",
        `export const value = ${symbol};\n`,
      );
      const result = run(fixture);
      expect(result.status, symbol).toBe(1);
      expect(result.stderr).toContain("LEGACY_SYMBOL");
    }
  });

  it("fails when a non-allowlisted module imports InputClearButton", () => {
    const root = freshRoot();
    writeFixture(
      root,
      "packages/ui/src/components/ui/button.tsx",
      'import { InputClearButton } from "./input-clear-button";\nexport const Button = InputClearButton;\n',
    );

    const result = run(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("INPUT_CLEAR_NON_ALLOWLIST");
    expect(result.stderr).toContain("button.tsx");
  });

  it("allows the documented InputClearButton importers", () => {
    const root = freshRoot();
    for (const [relative, importer, symbol] of [
      ["packages/ui/src/components/ui/search-input.tsx", "search-input", "InputClearButton"],
      ["packages/ui/src/components/prompt/PromptHeader.tsx", "PromptHeader", "createInputClearButtonElement"],
      ["packages/ui/src/components/ui/input.tsx", "input", "InputClearButton"],
    ] as const) {
      writeFixture(
        root,
        relative,
        `import { ${symbol} } from "@workspace/ui/components/ui/input-clear-button";\n` +
          `export const ${importer}Consumer = ${symbol};\n`,
      );
    }

    expect(run(root).status).toBe(0);
  });

  it("fails when a non-allowlisted module imports the vanilla clear builder", () => {
    const root = freshRoot();
    writeFixture(
      root,
      "packages/ui/src/components/ui/button.tsx",
      'import { createInputClearButtonElement } from "./input-clear-button";\nexport const Button = createInputClearButtonElement;\n',
    );

    const result = run(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("INPUT_CLEAR_NON_ALLOWLIST");
    expect(result.stderr).toContain("button.tsx");
  });

  it("fails when a non-allowlisted module re-exports InputClearButton", () => {
    const root = freshRoot();
    writeFixture(
      root,
      "packages/ui/src/components/ui/button.tsx",
      'export { InputClearButton } from "./input-clear-button";\n',
    );

    const result = run(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("INPUT_CLEAR_NON_ALLOWLIST");
    expect(result.stderr).toContain("button.tsx");
  });

  it("fails when a non-allowlisted module star-re-exports the clear button module", () => {
    const root = freshRoot();
    writeFixture(
      root,
      "packages/ui/src/components/ui/button.tsx",
      'export * from "@workspace/ui/components/ui/input-clear-button";\n',
    );

    const result = run(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("INPUT_CLEAR_NON_ALLOWLIST");
    expect(result.stderr).toContain("button.tsx");
  });

  it("fails when a non-allowlisted module namespace-star-re-exports the clear button module", () => {
    const root = freshRoot();
    writeFixture(
      root,
      "packages/ui/src/components/ui/button.tsx",
      'export * as clearButton from "@workspace/ui/components/ui/input-clear-button";\n',
    );

    const result = run(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("INPUT_CLEAR_NON_ALLOWLIST");
    expect(result.stderr).toContain("button.tsx");
  });

  it("allows an allowlisted module to re-export InputClearButton", () => {
    const root = freshRoot();
    writeFixture(
      root,
      "packages/ui/src/components/ui/search-input.tsx",
      'export { InputClearButton } from "./input-clear-button";\n',
    );

    expect(run(root).status).toBe(0);
  });

  it("ignores a module's own test importing it relatively", () => {
    const root = freshRoot();
    writeFixture(
      root,
      "packages/ui/src/components/ui/input-clear-button.test.tsx",
      'import { InputClearButton } from "./input-clear-button";\nexport const t = InputClearButton;\n',
    );

    expect(run(root).status).toBe(0);
  });

  it("fails when a file defines @keyframes without prefers-reduced-motion", () => {
    const root = freshRoot();
    writeFixture(
      root,
      "packages/ui/src/styles/pulse.css",
      "@keyframes pulse-in { from { opacity: 0; } to { opacity: 1; } }\n",
    );

    const result = run(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("REDUCED_MOTION_MISSING");
    expect(result.stderr).toContain("pulse.css");
  });

  it("fails when a floating overlay owner uses recessed --sat-surface-2", () => {
    const root = freshRoot();
    writeFixture(
      root,
      "packages/ui/src/components/ui/popup-placement.ts",
      'export const c = "bg-[var(--sat-surface-2)]";\n',
    );

    const result = run(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("FLOATING_SURFACE_RECESSED_BG");
    expect(result.stderr).toContain("popup-placement.ts");
  });
});
