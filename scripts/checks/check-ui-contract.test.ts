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


  it("fails when the deleted vendor escape root reappears", () => {
    const root = freshRoot();
    writeFixture(
      root,
      "apps/desktop/src/renderer/app-shell/vendorEscapeRoot.tsx",
      "export const Root = () => null;\n",
    );
    const result = run(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("DELETED_MODULE_STILL_EXISTS");
    expect(result.stderr).toContain("vendorEscapeRoot.tsx");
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

  it("fails when any .tsx/.jsx module exists under renderer or packages/ui", () => {
    const uiRoot = freshRoot();
    writeFixture(uiRoot, "packages/ui/src/components/Legacy.tsx", "export const Legacy = () => null;\n");
    const uiResult = run(uiRoot);
    expect(uiResult.status).toBe(1);
    expect(uiResult.stderr).toContain("FIRST_PARTY_TSX");
    expect(uiResult.stderr).toContain("Legacy.tsx");

    const rendererRoot = freshRoot();
    writeFixture(rendererRoot, "apps/desktop/src/renderer/features/notes/Note.tsx", "export const Note = () => null;\n");
    const rendererResult = run(rendererRoot);
    expect(rendererResult.status).toBe(1);
    expect(rendererResult.stderr).toContain("FIRST_PARTY_TSX");
    expect(rendererResult.stderr).toContain("Note.tsx");

    const jsxRoot = freshRoot();
    writeFixture(jsxRoot, "apps/desktop/src/renderer/features/notes/Note.jsx", "export const Note = () => null;\n");
    const jsxResult = run(jsxRoot);
    expect(jsxResult.status).toBe(1);
    expect(jsxResult.stderr).toContain("FIRST_PARTY_TSX");

    const drawingRoot = freshRoot();
    writeFixture(
      drawingRoot,
      "apps/desktop/src/renderer/features/drawing/components/DrawingView.tsx",
      "export const View = () => null;\n",
    );
    const drawingResult = run(drawingRoot);
    expect(drawingResult.status).toBe(1);
    expect(drawingResult.stderr).toContain("FIRST_PARTY_TSX");
    expect(drawingResult.stderr).toContain("DrawingView.tsx");

    const testRoot = freshRoot();
    writeFixture(
      testRoot,
      "apps/desktop/src/renderer/features/drawing/DrawingView.test.tsx",
      "export const t = 1;\n",
    );
    const testResult = run(testRoot);
    expect(testResult.status).toBe(1);
    expect(testResult.stderr).toContain("FIRST_PARTY_TSX");
    expect(testResult.stderr).toContain("DrawingView.test.tsx");
  });

  it("fails when main, core, or preload imports React or scheduler", () => {
    for (const relative of [
      "apps/desktop/src/main/index.ts",
      "apps/desktop/src/core/index.ts",
      "apps/desktop/src/preload/index.ts",
    ]) {
      const root = freshRoot();
      writeFixture(root, relative, 'import { useState } from "react";\nexport const x = useState;\n');
      const result = run(root);
      expect(result.status, relative).toBe(1);
      expect(result.stderr).toContain("FIRST_PARTY_REACT");
    }

    const schedulerRoot = freshRoot();
    writeFixture(
      schedulerRoot,
      "apps/desktop/src/renderer/features/notes/schedule.ts",
      'import { unstable_scheduleCallback } from "scheduler";\nexport const x = unstable_scheduleCallback;\n',
    );
    const schedulerResult = run(schedulerRoot);
    expect(schedulerResult.status).toBe(1);
    expect(schedulerResult.stderr).toContain("FIRST_PARTY_REACT");
    expect(schedulerResult.stderr).toContain("scheduler");
  });

  it("allows React imports only in features/drawing/excalidrawMount.ts with zero JSX files", () => {
    const root = freshRoot();
    writeFixture(
      root,
      "apps/desktop/src/renderer/features/drawing/excalidrawMount.ts",
      'import React from "react";\nexport const mount = () => React.createElement("div");\n',
    );
    expect(run(root).status).toBe(0);

    const siblingRoot = freshRoot();
    writeFixture(
      siblingRoot,
      "apps/desktop/src/renderer/features/drawing/lib/other.ts",
      'import { useState } from "react";\nexport const useOther = useState;\n',
    );
    const siblingResult = run(siblingRoot);
    expect(siblingResult.status).toBe(1);
    expect(siblingResult.stderr).toContain("FIRST_PARTY_REACT");
    expect(siblingResult.stderr).toContain("features/drawing/lib/other.ts");

    const escapeRoot = freshRoot();
    writeFixture(
      escapeRoot,
      "apps/desktop/src/renderer/app-shell/vendorEscapeRoot.tsx",
      'import { useState } from "react";\nexport const Root = () => <div />;\n',
    );
    const escapeResult = run(escapeRoot);
    expect(escapeResult.status).toBe(1);
    expect(escapeResult.stderr).toContain("DELETED_MODULE_STILL_EXISTS");
  }, 15_000);

  it("rejects React and TSX under features/canvas now that canvas is native", () => {
    const root = freshRoot();
    writeFixture(
      root,
      "apps/desktop/src/renderer/features/canvas/components/CanvasView.tsx",
      'import { useState } from "react";\nexport const View = () => <div />;\n',
    );
    const result = run(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("FIRST_PARTY_TSX");
    expect(result.stderr).toContain("features/canvas/components/CanvasView.tsx");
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
  }, 15_000);

  it("fails when a non-allowlisted module imports InputClearButton", () => {
    const root = freshRoot();
    writeFixture(
      root,
      "packages/ui/src/components/ui/button.ts",
      'import { InputClearButton } from "./input-clear-button";\nexport const Button = InputClearButton;\n',
    );

    const result = run(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("INPUT_CLEAR_NON_ALLOWLIST");
    expect(result.stderr).toContain("button.ts");
  });

  it("allows the documented InputClearButton importers", () => {
    const root = freshRoot();
    for (const [relative, importer, symbol] of [
      ["packages/ui/src/components/prompt/PromptHeader.ts", "PromptHeader", "createInputClearButtonElement"],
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
      "packages/ui/src/components/ui/button.ts",
      'import { createInputClearButtonElement } from "./input-clear-button";\nexport const Button = createInputClearButtonElement;\n',
    );

    const result = run(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("INPUT_CLEAR_NON_ALLOWLIST");
    expect(result.stderr).toContain("button.ts");
  });

  it("fails when a non-allowlisted module re-exports InputClearButton", () => {
    const root = freshRoot();
    writeFixture(
      root,
      "packages/ui/src/components/ui/button.ts",
      'export { InputClearButton } from "./input-clear-button";\n',
    );

    const result = run(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("INPUT_CLEAR_NON_ALLOWLIST");
    expect(result.stderr).toContain("button.ts");
  });

  it("fails when a non-allowlisted module star-re-exports the clear button module", () => {
    const root = freshRoot();
    writeFixture(
      root,
      "packages/ui/src/components/ui/button.ts",
      'export * from "@workspace/ui/components/ui/input-clear-button";\n',
    );

    const result = run(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("INPUT_CLEAR_NON_ALLOWLIST");
    expect(result.stderr).toContain("button.ts");
  });

  it("fails when a non-allowlisted module namespace-star-re-exports the clear button module", () => {
    const root = freshRoot();
    writeFixture(
      root,
      "packages/ui/src/components/ui/button.ts",
      'export * as clearButton from "@workspace/ui/components/ui/input-clear-button";\n',
    );

    const result = run(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("INPUT_CLEAR_NON_ALLOWLIST");
    expect(result.stderr).toContain("button.ts");
  });

  it("allows an allowlisted module to re-export InputClearButton", () => {
    const root = freshRoot();
    writeFixture(
      root,
      "packages/ui/src/components/prompt/PromptHeader.ts",
      'export { InputClearButton } from "./input-clear-button";\n',
    );

    expect(run(root).status).toBe(0);
  });

  it("ignores a module's own test importing it relatively", () => {
    const root = freshRoot();
    writeFixture(
      root,
      "packages/ui/src/components/ui/input-clear-button.test.ts",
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

  it("fails when floating chrome uses a raw Tailwind shadow class", () => {
    const root = freshRoot();
    writeFixture(
      root,
      "apps/desktop/src/renderer/app-shell/toast.ts",
      'export const c = "rounded-[10px] shadow-xl";\n',
    );
    const rawResult = run(root);
    expect(rawResult.status).toBe(1);
    expect(rawResult.stderr).toContain("RAW_FLOATING_SHADOW");
    expect(rawResult.stderr).toContain("toast.ts");

    const tokenRoot = freshRoot();
    writeFixture(
      tokenRoot,
      "apps/desktop/src/renderer/app-shell/toast.ts",
      'export const c = "shadow-[var(--sat-shadow-lg)] shadow-[var(--sat-shadow-md)]";\n',
    );
    expect(run(tokenRoot).status).toBe(0);
  });

  it("fails when a *.types.ts or *-types.ts sidecar filename is added", () => {
    for (const relative of [
      "packages/ui/src/components/ui/button.types.ts",
      "apps/desktop/src/renderer/features/notes/note-types.ts",
    ]) {
      const root = freshRoot();
      writeFixture(root, relative, "export interface X { readonly value: string }\n");
      const result = run(root);
      expect(result.status, relative).toBe(1);
      expect(result.stderr).toContain("FORBIDDEN_TYPES_FILENAME");
      expect(result.stderr).toContain(relative);
    }
  });

  it("fails when a vanilla-primitive mount is missing from the agent parity test", () => {
    const root = freshRoot();
    writeFixture(
      root,
      "packages/ui/src/components/ui/vanilla-primitive/index.ts",
      "export function mountVanillaButton() {}\nexport function mountVanillaNew() {}\n",
    );
    writeFixture(
      root,
      "packages/ui/src/components/ui/vanilla-primitive.agent.test.ts",
      'import { mountVanillaButton } from "./vanilla-primitive";\nvoid mountVanillaButton;\n',
    );
    const result = run(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("VANILLA_PRIMITIVE_AGENT_PARITY");
    expect(result.stderr).toContain("mountVanillaNew");
  });

  it("passes when every vanilla-primitive mount appears in the agent parity test", () => {
    const root = freshRoot();
    writeFixture(
      root,
      "packages/ui/src/components/ui/vanilla-primitive/index.ts",
      "export function mountVanillaButton() {}\n",
    );
    writeFixture(
      root,
      "packages/ui/src/components/ui/vanilla-primitive.agent.test.ts",
      'import { mountVanillaButton } from "./vanilla-primitive";\nvoid mountVanillaButton;\n',
    );
    expect(run(root).status).toBe(0);
  });
});
